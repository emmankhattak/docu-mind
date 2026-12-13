"use client";



import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import {
  ArrowRight, CircleAlert, Download, ExternalLink, FileDown, FileText, LoaderCircle,
  LogOut, Plus, Printer, Sparkles, Trash2, Upload, User, X,
} from "lucide-react";
import ConfirmDialog from "../components/ConfirmDialog";
import ConversationList from "../components/ConversationList";
import PrintView, { type PrintJob } from "../components/PrintView";
import SourceSummary from "../components/SourceSummary";
import SuggestedActions, { type DocumentActionId } from "../components/SuggestedActions";
import { Toaster, useToasts } from "../components/Toasts";
import { conversationToMarkdown } from "../lib/exporters";
import type { Conversation, Doc, Msg, Source } from "../lib/types";
import { describeError, normalizeCitations, slugify } from "../lib/utils";



// Fixed at build time. Vercel builds refuse a missing or local value (see
// next.config.mjs); the localhost fallback is only for running it yourself.
const API = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

const SESSION_EXPIRED = "Your session has expired. Please log in again.";

// Thrown when the API rejects the saved login (401). The app has already gone
// back to the login screen by then, so callers just stop without another error.
class SessionExpiredError extends Error {}



export default function Home() {

  const [token, setToken] = useState("");

  const [email, setEmail] = useState("");

  const [password, setPassword] = useState("");

  const [signup, setSignup] = useState(false);

  const [docs, setDocs] = useState<Doc[]>([]);

  const [selected, setSelected] = useState<number[]>([]);

  const [messages, setMessages] = useState<Msg[]>([]);

  const [question, setQuestion] = useState("");

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState("");

  const [conversation, setConversation] = useState<number | null>(null);

  const [history, setHistory] = useState<Conversation[]>([]);

  const [passage, setPassage] = useState<Source | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const passageRef = useRef<HTMLDivElement | null>(null);
  const { toasts, push: toast, dismiss: dismissToast } = useToasts();
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  // Documents uploaded in this session: auto-selected once they're ready.
  const pendingUploads = useRef<Set<number>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [docDeleteTarget, setDocDeleteTarget] = useState<Doc | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [serverWaking, setServerWaking] = useState(false);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);

  const readyDocCount = docs.filter(doc => doc.status === "ready").length;
  const activeConversation = history.find(item => item.id === conversation) || null;
  const chatTitle = activeConversation?.title
    || messages.find(message => message.role === "user")?.content.slice(0, 100)
    || "New research";
  const canExport = !busy && messages.some(message => message.role === "assistant" && message.content.trim());

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages]);

  useEffect(() => {
    if (passage) passageRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [passage]);

  // Print the print-only view, then restore the page. The document title
  // becomes the suggested file name when saving as PDF.
  useEffect(() => {
    if (!printJob) return;
    const previousTitle = document.title;
    document.title = `${printJob.title} - DocuMind`;
    const finish = () => setPrintJob(null);
    window.addEventListener("afterprint", finish, { once: true });
    const timer = window.setTimeout(() => window.print(), 60);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", finish);
      document.title = previousTitle;
    };
  }, [printJob]);



  useEffect(() => {

    setToken(localStorage.getItem("documind_token") || "");

  }, []);

  // Free hosting puts the API to sleep when nobody uses it, and waking it takes
  // a few minutes. Start waking it as soon as the page opens, and say so if it
  // is slow, instead of leaving buttons that seem to do nothing.
  useEffect(() => {
    let cancelled = false;
    const slow = window.setTimeout(() => { if (!cancelled) setServerWaking(true); }, 3000);
    (async () => {
      const started = Date.now();
      let awake = false;
      while (!cancelled && !awake && Date.now() - started < 5 * 60_000) {
        try {
          // AbortSignal.timeout is missing in older browsers (e.g. Safari 15).
          const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(45_000) : undefined;
          const response = await fetch(API + "/health", { cache: "no-store", signal });
          awake = response.ok;
        } catch {
          // Still starting up: try again shortly.
        }
        if (!awake) await new Promise(resolve => window.setTimeout(resolve, 4000));
      }
      window.clearTimeout(slow);
      if (cancelled) return;
      setServerWaking(false);
      if (!awake) setError("The server isn't responding right now. Please try again in a few minutes.");
    })();
    return () => { cancelled = true; window.clearTimeout(slow); };
  }, []);



  async function request(path: string, opts: RequestInit = {}) {

    const response = await fetch(API + path, {

      ...opts,

      headers: { Authorization: "Bearer " + token, ...opts.headers },

    });

    if (response.status === 401) throw sessionExpired();

    if (!response.ok) throw new Error((await response.text()).slice(0, 250));

    return response.json();

  }

  // Login tokens last 24 hours. When the API stops accepting the saved one,
  // return to the login screen with a clear message instead of leaving a
  // workspace where every upload and question silently fails.
  function sessionExpired() {
    logout();
    setError(SESSION_EXPIRED);
    return new SessionExpiredError(SESSION_EXPIRED);
  }



  async function refresh() {

    try {

      const documents: Doc[] = await request("/documents");

      setDocs(documents);

      announceReady(documents);

      setHistory(await request("/conversations"));

    } catch (err) {

      if (err instanceof SessionExpiredError) return;

      setError(describeError(err));

    }

  }



  useEffect(() => {

    if (token) void refresh();

  }, [token]);



  useEffect(() => {

    if (!token || !docs.some(d => d.status === "queued" || d.status === "processing")) return;

    const timer = setInterval(() => { void refresh(); }, 3500);

    return () => clearInterval(timer);

  }, [token, docs]);



  async function auth() {

    setError("");

    try {

      const response = await fetch(API + (signup ? "/auth/signup" : "/auth/login"), {

        method: "POST",

        headers: { "Content-Type": "application/json" },

        body: JSON.stringify({ email, password }),

      });

      if (!response.ok) throw new Error(await response.text());

      const data = await response.json();

      localStorage.setItem("documind_token", data.access_token);

      setToken(data.access_token);

    } catch (err) {

      setError(describeError(err));

    }

  }



  // Select a document uploaded in this session as soon as it finishes processing.
  function announceReady(documents: Doc[]) {
    for (const doc of documents) {
      if (!pendingUploads.current.has(doc.id)) continue;
      if (doc.status === "ready") {
        pendingUploads.current.delete(doc.id);
        setSelected(prev => prev.includes(doc.id) ? prev : [...prev, doc.id]);
        toast(`${doc.filename} is ready and selected.`, "success");
      } else if (doc.status === "failed") {
        pendingUploads.current.delete(doc.id);
        toast(`${doc.filename} couldn't be processed.`, "error");
      }
    }
  }

  async function upload(file: File) {
    setError("");
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      toast("Only PDF files can be uploaded.", "error");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      toast("That PDF is larger than the 25 MB limit.", "error");
      return;
    }
    const body = new FormData();
    body.append("file", file);
    setUploading(true);
    try {
      const created: { id: number } = await request("/documents/upload", { method: "POST", body });
      pendingUploads.current.add(created.id);
      toast(`Uploaded ${file.name}. Processing…`, "info");
      await refresh();
    } catch (err) {
      if (err instanceof SessionExpiredError) return;
      toast(`Upload failed: ${describeError(err)}`, "error");
    } finally {
      setUploading(false);
    }
  }



  // `shortcut` runs a document action (summary, flashcards, ...) through the
  // same /query endpoint; without it the typed question is asked as before.
  async function ask(shortcut?: { question: string; action: DocumentActionId }) {
    const q = (shortcut ? shortcut.question : question).trim();
    if (!q || !selected.length || busy) return;
    const assistantIndex = messages.length + 1;
    if (!shortcut) setQuestion("");
    setBusy(true);
    setError("");
    setMessages(prev => [...prev, { role: "user", content: q }, { role: "assistant", content: "", citations: [] }]);

    // Update the specific answer being streamed, not whichever message is last.
    const updateAnswer = (update: (message: Msg) => Msg) => {
      setMessages(prev => prev.map((message, index) =>
        index === assistantIndex ? update(message) : message
      ));
    };

    try {
      const response = await fetch(API + "/query", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({
          question: q,
          document_ids: selected,
          conversation_id: conversation,
          ...(shortcut ? { action: shortcut.action } : {}),
        }),
        cache: "no-store",
      });
      if (response.status === 401) throw sessionExpired();
      if (!response.ok) throw new Error((await response.text()).slice(0, 300));
      if (!response.body) throw new Error("Streaming response unavailable");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let failed = false;
      let finished = false;
      let receivedText = "";
      let streamedConversationId: number | null = null;

      function processFrame(frame: string) {
        let event = "";
        const dataLines: string[] = [];
        for (const line of frame.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
        }
        if (!dataLines.length) return;
        const item = JSON.parse(dataLines.join("\n"));

        if (event === "sources") {
          streamedConversationId = Number(item.conversation_id);
          setConversation(streamedConversationId);
          updateAnswer(message => ({ ...message, citations: item.sources || [] }));
        } else if (event === "token") {
          const text = String(item.text || "");
          receivedText += text;
          updateAnswer(message => ({ ...message, content: receivedText }));
        } else if (event === "done") {
          finished = true;
        } else if (event === "error") {
          failed = true;
          setError(item.message || "Generation failed");
          updateAnswer(message => ({
            ...message,
            content: receivedText || "Generation failed. Please try again.",
          }));
        }
      }

      function processBuffer(flush = false) {
        buffer = buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          if (frame.trim()) processFrame(frame);
          boundary = buffer.indexOf("\n\n");
        }
        if (flush && buffer.trim()) {
          processFrame(buffer);
          buffer = "";
        }
      }

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        processBuffer();
      }
      buffer += decoder.decode();
      processBuffer(true);

      if (!failed && !receivedText) {
        setError("No answer text was received. Please try again.");
        updateAnswer(message => ({ ...message, content: "No answer received." }));
      }
      // Authoritative fallback: reload the saved assistant message after streaming.
      // This also repairs the display when browser SSE updates were missed.
      if (!failed && streamedConversationId !== null) {
        let restored = false;
        for (let attempt = 0; attempt < 4 && !restored; attempt++) {
          try {
            const savedResponse = await fetch(
              `${API}/conversations/${streamedConversationId}`,
              { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
            );
            if (!savedResponse.ok) throw new Error(`Conversation reload failed (${savedResponse.status})`);
            const saved: { messages: Msg[] } = await savedResponse.json();
            const last = saved.messages[saved.messages.length - 1];
            if (last?.role === "assistant" && last.content?.trim()) {
              setMessages(saved.messages);
              restored = true;
              setError("");
            }
          } catch (reloadError) {
            if (attempt === 3 && !receivedText) setError(String(reloadError));
          }
          if (!restored && attempt < 3) {
            await new Promise<void>(resolve => setTimeout(resolve, 600));
          }
        }
        if (!restored && !receivedText) {
          setError("Answer finished, but could not be loaded. Open the conversation in the sidebar.");
        }
      }
      if (!failed) {
        try {
          const conversations: Conversation[] = await request("/conversations");
          setHistory(conversations);
        } catch {
          // Keep the answer visible if sidebar refresh fails.
        }
      }
      if (!finished && !failed && receivedText) {
        // A network interruption may prevent the final done event.
        setError("The response connection closed before completion; the text received is shown.");
      }
    } catch (err) {
      if (err instanceof SessionExpiredError) return;
      setError(describeError(err));
      updateAnswer(message => ({
        ...message,
        content: message.content || "Unable to generate an answer.",
      }));
    } finally {
      setBusy(false);
    }
  }

  async function openPdfAtPage(documentId: number, page: number) {

    // Open the tab synchronously to avoid popup blockers.

    const tab = window.open("about:blank", "_blank");

    if (!tab) {

      setError("Allow pop-ups for this site to open PDFs.");

      return;

    }

    try {

      tab.document.title = "Loading PDF...";

      // Ask the API for a short-lived direct link, then let the browser's own
      // PDF viewer open it. More reliable than a blob: URL, and #page works.
      const response = await fetch(`${API}/documents/${documentId}/pdf-link`, {

        headers: { Authorization: `Bearer ${token}` },

      });

      if (response.status === 401) throw sessionExpired();

      if (!response.ok) throw new Error(`PDF request failed (${response.status})`);

      const { url } = await response.json();

      tab.location.replace(`${API}${url}#page=${page}`);

    } catch (err) {

      tab.close();

      if (err instanceof SessionExpiredError) return;

      setError(`Could not open PDF: ${describeError(err)}`);

    }

  }



  function renderAnswer(content: string, citations: Source[] = []) {
    // Convert [n] text markers into safe internal links before Markdown rendering.
    // The renderer only handles links that resolve to an actual source.
    function citationPlugin() {
      return (tree: any) => {
        function visit(node: any) {
          if (!node || !Array.isArray(node.children)) return;
          if (node.type === "link" || node.type === "linkReference" || node.type === "code" || node.type === "inlineCode") return;
          const children: any[] = [];
          for (const child of node.children) {
            if (child.type !== "text") {
              visit(child);
              children.push(child);
              continue;
            }
            const text = String(child.value);
            const pattern = /\[(\d+)\]/g;
            let offset = 0;
            for (const match of text.matchAll(pattern)) {
              const start = match.index ?? 0;
              if (start > offset) children.push({ type: "text", value: text.slice(offset, start) });
              const number = Number(match[1]);
              const source = citations[number - 1];
              if (source?.marker === match[0]) {
                children.push({
                  type: "link",
                  url: `#documind-citation-${number}`,
                  children: [{ type: "text", value: match[0] }],
                });
              } else {
                children.push({ type: "text", value: match[0] });
              }
              offset = start + match[0].length;
            }
            if (offset < text.length) children.push({ type: "text", value: text.slice(offset) });
          }
          node.children = children;
        }
        visit(tree);
      };
    }

    return (
      <div className="research-markdown">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, citationPlugin]}
          rehypePlugins={[rehypeSanitize]}
          components={{
            a: ({ href, children }) => {
              const match = href?.match(/^#documind-citation-(\d+)$/);
              if (match) {
                const source = citations[Number(match[1]) - 1];
                if (source) return (
                  <button type="button" className="citation-link"
                    title={`Open ${source.filename}, page ${source.page}`}
                    onClick={() => void openPdfAtPage(source.document_id, source.page)}>
                    {children}
                  </button>
                );
              }
              return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
            },
          }}
        >
          {normalizeCitations(content)}
        </ReactMarkdown>
      </div>
    );
  }

  function exportAnswer(message: Msg, format: "word" | "markdown") {
    const citations = message.citations || [];
    const references = citations.map(s => `${s.marker} ${s.filename}, page ${s.page}`).join("\n");
    const text = `${normalizeCitations(message.content)}\n\nSources\n${references}`;
    if (format === "markdown") {
      const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
      downloadBlob(blob, "documind-research.md");
      return;
    }
    // HTML .doc format is readable by Microsoft Word (not a .docx file).
    const escapeHtml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const html = `<html><head><meta charset="utf-8"></head><body><h1>DocuMind Research Report</h1><pre style="white-space:pre-wrap;font-family:Calibri,sans-serif">${escapeHtml(normalizeCitations(message.content))}</pre><h2>Sources</h2><pre>${escapeHtml(references)}</pre></body></html>`;
    downloadBlob(new Blob([html], { type: "application/msword" }), "documind-research.doc");
  }

  function downloadBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  // One question and its answer, formatted for print / Save as PDF.
  function printAnswer(message: Msg) {
    const index = messages.indexOf(message);
    const asked = index > 0 && messages[index - 1].role === "user" ? [messages[index - 1]] : [];
    setPrintJob({ title: chatTitle, messages: [...asked, message] });
  }

  function exportConversation(format: "markdown" | "pdf") {
    if (!canExport) return;
    if (format === "pdf") {
      setPrintJob({ title: chatTitle, messages });
      return;
    }
    const markdown = conversationToMarkdown(chatTitle, messages);
    downloadBlob(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), `documind-${slugify(chatTitle)}.md`);
    toast("Conversation exported as Markdown.", "success");
  }

  function runShortcut(action: DocumentActionId, prompt: string) {
    void ask({ question: prompt, action });
  }

  function startNewResearch() {
    setConversation(null);
    setMessages([]);
    setPassage(null);
    setError("");
  }

  async function renameConversation(id: number, title: string): Promise<boolean> {
    try {
      const updated: Conversation = await request(`/conversations/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      setHistory(prev => prev.map(item => item.id === id ? { ...item, title: updated.title } : item));
      toast("Chat renamed.", "success");
      return true;
    } catch (err) {
      if (err instanceof SessionExpiredError) return false;
      toast(`Couldn't rename the chat: ${describeError(err)}`, "error");
      return false;
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      const response = await fetch(`${API}/conversations/${target.id}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer " + token },
      });
      if (response.status === 401) throw sessionExpired();
      // 404 means it's already gone (e.g. deleted in another tab): treat as deleted.
      if (!response.ok && response.status !== 404) throw new Error((await response.text()).slice(0, 250));
      setHistory(prev => prev.filter(item => item.id !== target.id));
      // The open chat was deleted: go back to a fresh, empty research view.
      if (conversation === target.id) startNewResearch();
      setDeleteTarget(null);
      toast(`Deleted “${target.title}”.`, "success");
    } catch (err) {
      if (err instanceof SessionExpiredError) return;
      toast(`Couldn't delete the chat: ${describeError(err)}`, "error");
    } finally {
      setDeleting(false);
    }
  }

  async function confirmDeleteDocument() {
    if (!docDeleteTarget || deleting) return;
    const target = docDeleteTarget;
    setDeleting(true);
    try {
      const response = await fetch(`${API}/documents/${target.id}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer " + token },
      });
      if (response.status === 401) throw sessionExpired();
      // 404 means it's already gone (e.g. deleted in another tab): treat as deleted.
      if (!response.ok && response.status !== 404) throw new Error((await response.text()).slice(0, 250));
      setDocs(prev => prev.filter(doc => doc.id !== target.id));
      setSelected(prev => prev.filter(id => id !== target.id));
      pendingUploads.current.delete(target.id);
      setPassage(prev => (prev && prev.document_id === target.id ? null : prev));
      setDocDeleteTarget(null);
      toast(`Deleted “${target.filename}”.`, "success");
    } catch (err) {
      if (err instanceof SessionExpiredError) return;
      toast(`Couldn't delete the document: ${describeError(err)}`, "error");
    } finally {
      setDeleting(false);
    }
  }

  function logout() {
    localStorage.removeItem("documind_token");
    setToken("");
    setMessages([]);
    setDocs([]);
    setSelected([]);
    setHistory([]);
    setConversation(null);
    setPassage(null);
    setError("");
    setDeleteTarget(null);
    setDocDeleteTarget(null);
    pendingUploads.current.clear();
  }

  async function openConversation(id: number) {

    setError("");

    setPassage(null);

    try {

      const data = await request("/conversations/" + id);

      setConversation(id);

      setMessages(data.messages);

    } catch (err) {

      if (err instanceof SessionExpiredError) return;

      setError(describeError(err));

    }

  }



  const wakeBanner = serverWaking ? (
    <div className="wake-banner" role="status">
      <LoaderCircle size={16} className="spin" aria-hidden="true" />
      <span>
        <strong>Starting the server…</strong> This free demo sleeps when nobody is using it,
        so the first visit can take up to 3 minutes. You can start typing meanwhile.
      </span>
    </div>
  ) : null;

  if (!token) {

    return (

      <>
      {wakeBanner}
      <div className="card auth">

        <h1>✦ DocuMind</h1>

        <p className="muted">Upload research papers, compare findings, and ask questions across PDFs with evidence-backed answers and clickable source citations.</p>

        <h2>{signup ? "Create account" : "Welcome back"}</h2>

        <form onSubmit={event => { event.preventDefault(); void auth(); }}>

          <input type="email" placeholder="Email" value={email} onChange={event => setEmail(event.target.value)} required />

          <input type="password" placeholder="Password (8+ characters)" value={password} onChange={event => setPassword(event.target.value)} maxLength={128} required />

          <button type="submit" style={{ width: "100%" }}>{signup ? "Sign up" : "Log in"}</button>

        </form>

        <p className="error">{error}</p>

        <button type="button" onClick={() => setSignup(!signup)} style={{ background: "transparent" }}>

          {signup ? "Already registered? Log in" : "New here? Create an account"}

        </button>
        <div className="auth-credit">Created by <strong>Emman Khattak</strong> · <a href="https://github.com/emmankhattak" target="_blank" rel="noopener noreferrer">GitHub ↗</a></div>

      </div>
      </>

    );

  }



  const emptyHint = selected.length
    ? `${selected.length} document${selected.length > 1 ? "s" : ""} selected. Pick a shortcut or ask your own question.`
    : readyDocCount
      ? "Select one or more ready documents in the sidebar to begin."
      : docs.length
        ? "Your documents are still processing. You can select them once they're ready."
        : "Upload a PDF in the sidebar to begin.";

  return (
    <>
    {wakeBanner}
    <div className="app" data-printing={printJob ? "true" : undefined}>

      <aside className="sidebar">

        <div className="sidebar-brand">
          <span className="logo-mark" aria-hidden="true"><Sparkles size={18} /></span>
          <div>
            <h1>DocuMind</h1>
            <p className="muted">Your research workspace</p>
          </div>
        </div>

        <button type="button" className="btn-primary new-chat" onClick={startNewResearch}>
          <Plus size={16} aria-hidden="true" /> New research
        </button>

        <section className="side-section" aria-labelledby="documents-heading">
          <div className="side-heading">
            <h3 id="documents-heading">Documents</h3>
            {readyDocCount > 0 && <span className="count">{selected.length} of {readyDocCount} selected</span>}
          </div>

          <label
            className={"dropzone" + (dragOver ? " drag" : "") + (uploading ? " busy" : "")}
            onDragOver={event => { event.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={event => {
              event.preventDefault();
              setDragOver(false);
              const file = event.dataTransfer.files?.[0];
              if (file && !uploading) void upload(file);
            }}
          >
            <input
              aria-label="Upload PDF"
              className="sr-only"
              type="file"
              accept=".pdf,application/pdf"
              disabled={uploading}
              onChange={event => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
                event.target.value = "";
              }}
            />
            <span className="dropzone-icon" aria-hidden="true">
              {uploading ? <LoaderCircle size={18} className="spin" /> : <Upload size={18} />}
            </span>
            <span className="dropzone-text">
              <strong>{uploading ? "Uploading…" : "Upload a PDF"}</strong>
              <small>Drop a file here or browse · up to 25 MB, 100 pages</small>
            </span>
          </label>

          {docs.length === 0 ? (
            <p className="side-empty">No documents yet. Upload a research paper to get started.</p>
          ) : (
            <ul className="doc-list">
              {docs.map(doc => (
                <li key={doc.id}>
                  <label className={"doc" + (selected.includes(doc.id) ? " selected" : "") + (doc.status !== "ready" ? " unavailable" : "")}>
                    <input
                      type="checkbox"
                      disabled={doc.status !== "ready"}
                      checked={selected.includes(doc.id)}
                      onChange={event => setSelected(prev => event.target.checked ? [...prev, doc.id] : prev.filter(id => id !== doc.id))}
                    />
                    <span className="doc-body">
                      <span className="doc-name">{doc.filename}</span>
                      <span className="doc-meta">
                        <span className={`status status-${doc.status}`}>
                          {(doc.status === "queued" || doc.status === "processing") && <LoaderCircle size={11} className="spin" aria-hidden="true" />}
                          {doc.status}
                        </span>
                        {doc.page_count ? <span>{doc.page_count} pages</span> : null}
                      </span>
                      {doc.error && <small className="error">{doc.error}</small>}
                    </span>
                  </label>
                  <button
                    type="button"
                    className="icon-btn doc-delete"
                    aria-label={`Delete document “${doc.filename}”`}
                    title="Delete document"
                    disabled={busy}
                    onClick={() => setDocDeleteTarget(doc)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="side-section" aria-labelledby="conversations-heading">
          <div className="side-heading">
            <h3 id="conversations-heading">Conversations</h3>
          </div>
          <ConversationList
            conversations={history}
            activeId={conversation}
            lockedId={busy ? conversation : null}
            onOpen={id => void openConversation(id)}
            onRename={renameConversation}
            onDelete={setDeleteTarget}
          />
        </section>

        <button type="button" className="btn-ghost logout" onClick={logout}>
          <LogOut size={16} aria-hidden="true" /> Log out
        </button>

      </aside>



      <main className="main">

      <section className="brand-intro" aria-label="About DocuMind">
        <span className="brand-eyebrow">AI-POWERED RESEARCH WORKSPACE</span>
        <h1>Research smarter with <span>DocuMind.</span></h1>
        <p>Turn your research papers into answers you can trust. Upload PDFs, ask questions across multiple documents, compare findings, and explore evidence-backed insights with clickable citations to the original pages.</p>
      </section>

        <div className="card chat-panel">

          <div className="chat-header">
            <div className="chat-heading">
              <span className="chat-kicker">{conversation ? "Conversation" : "New research"}</span>
              <h2 className="chat-title" title={chatTitle}>{chatTitle}</h2>
            </div>
            <div className="chat-actions">
              <button type="button" className="btn-ghost btn-sm" disabled={!canExport} onClick={() => exportConversation("markdown")} title="Download this conversation as Markdown">
                <FileDown size={15} aria-hidden="true" /> Markdown
              </button>
              <button type="button" className="btn-ghost btn-sm" disabled={!canExport} onClick={() => exportConversation("pdf")} title="Save this conversation as a PDF">
                <Printer size={15} aria-hidden="true" /> PDF
              </button>
            </div>
          </div>

          <div className="messages">

            {messages.length === 0 && (
              <div className="empty-chat">
                <span className="empty-icon" aria-hidden="true"><Sparkles size={22} /></span>
                <h2>What would you like to discover?</h2>
                <p className="muted">{emptyHint}</p>
                <SuggestedActions variant="cards" disabled={!selected.length || busy} documentCount={selected.length} onRun={runShortcut} />
                <p className="muted small">Or ask your own question, for example: “Compare the main findings of these papers and cite the relevant pages.”</p>
              </div>
            )}

            {messages.map((message, index) => {
              const isUser = message.role === "user";
              const citations = message.citations || [];
              return (
                <div className={"bubble " + (isUser ? "user" : "assistant")} key={index}>

                  <div className="bubble-head">
                    <span className={"avatar " + (isUser ? "avatar-user" : "avatar-ai")} aria-hidden="true">
                      {isUser ? <User size={13} /> : <Sparkles size={13} />}
                    </span>
                    <strong>{isUser ? "You" : "DocuMind"}</strong>
                  </div>

                  <div className="bubble-body">
                    {message.content
                      ? isUser
                        ? message.content
                        : renderAnswer(message.content, citations)
                      : (
                        <span className="typing" role="status">
                          <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span>
                          {citations.length ? "Writing the answer…" : "Searching your documents…"}
                        </span>
                      )}
                  </div>

                  {!isUser && message.content.trim() && citations.length > 0 && (
                    <SourceSummary citations={citations} content={message.content} onOpenPage={(documentId, page) => void openPdfAtPage(documentId, page)} />
                  )}

                  {citations.length > 0 && (
                    <details className="source-details">
                      <summary>Excerpts used ({citations.length})</summary>
                      <ul>
                        {citations.map((source, sourceIndex) => (
                          <li className="excerpt-row" key={`${source.chunk_id}-${sourceIndex}`}>
                            <span className="marker">{source.marker}</span>
                            <span className="excerpt-label">{source.filename} · Page {source.page}</span>
                            <button type="button" className="btn-ghost btn-xs" onClick={() => setPassage(source)}>View excerpt</button>
                            <button type="button" className="btn-ghost btn-xs" onClick={() => void openPdfAtPage(source.document_id, source.page)}>
                              Open PDF <ExternalLink size={12} aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  {!isUser && message.content.trim() && (
                    <div className="export-actions">
                      <button type="button" className="btn-ghost btn-xs" onClick={() => printAnswer(message)}><Printer size={13} aria-hidden="true" /> Print / Save PDF</button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => exportAnswer(message, "word")}><FileText size={13} aria-hidden="true" /> Word (.doc)</button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => exportAnswer(message, "markdown")}><Download size={13} aria-hidden="true" /> Markdown</button>
                    </div>
                  )}

                </div>
              );
            })}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {messages.length > 0 && selected.length > 0 && (
          <SuggestedActions variant="chips" disabled={busy} documentCount={selected.length} onRun={runShortcut} />
        )}

        <div className="composer">
          <input
            value={question}
            aria-label="Ask a question about the selected documents"
            onChange={event => setQuestion(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") void ask(); }}
            placeholder={selected.length ? "Ask across selected documents..." : "Select documents to begin"}
          />
          <button type="button" className="btn-primary" disabled={busy || !selected.length || !question.trim()} onClick={() => void ask()}>
            {busy
              ? <><LoaderCircle size={16} className="spin" aria-hidden="true" /> Generating…</>
              : <>Ask <ArrowRight size={16} aria-hidden="true" /></>}
          </button>
        </div>

        {error && (
          <div className="inline-error" role="alert">
            <CircleAlert size={16} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {passage && (
          <div className="card passage-card" ref={passageRef}>
            <div className="passage-head">
              <div>
                <span className="chat-kicker">Excerpt {passage.marker}</span>
                <h3>{passage.filename} · Page {passage.page}</h3>
              </div>
              <div className="passage-actions">
                <button type="button" className="btn-ghost btn-sm" onClick={() => void openPdfAtPage(passage.document_id, passage.page)}>
                  <ExternalLink size={14} aria-hidden="true" /> Open original PDF
                </button>
                <button type="button" className="icon-btn" aria-label="Close excerpt" onClick={() => setPassage(null)}>
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
            <p className="passage-text">{passage.text}</p>
          </div>
        )}

      <footer className="developer-footer">
        <div className="developer-portrait" aria-hidden="true">
          <span className="developer-initials">EK</span>
        </div>
        <div className="developer-details">
          <span className="brand-eyebrow">MEET THE CREATOR</span>
          <h2>Built by Emman Khattak</h2>
          <p>Designed and developed with curiosity, care, and a love for making research easier.</p>
          <nav className="developer-links" aria-label="Developer social links">
            <a href="https://www.linkedin.com/in/emman-khattak" target="_blank" rel="noopener noreferrer">LinkedIn ↗</a>
            <a href="https://github.com/emmankhattak" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
            <a href="https://portfolio-ten-blond-72.vercel.app" target="_blank" rel="noopener noreferrer">Portfolio ↗</a>
          </nav>
        </div>
      </footer>
      </main>

    </div>

    <ConfirmDialog
      open={deleteTarget !== null}
      title="Delete this chat?"
      confirmLabel="Delete chat"
      busy={deleting}
      onCancel={() => setDeleteTarget(null)}
      onConfirm={() => void confirmDelete()}
    >
      <p>“{deleteTarget?.title}” and all of its messages will be permanently deleted. This can&apos;t be undone.</p>
      <p className="muted">Your uploaded documents are not affected.</p>
    </ConfirmDialog>

    <ConfirmDialog
      open={docDeleteTarget !== null}
      title="Delete this document?"
      confirmLabel="Delete document"
      busy={deleting}
      onCancel={() => setDocDeleteTarget(null)}
      onConfirm={() => void confirmDeleteDocument()}
    >
      <p>“{docDeleteTarget?.filename}” and its search index will be permanently deleted. This can&apos;t be undone.</p>
      <p className="muted">Chats that cited it keep their text, but their links to its pages will stop working.</p>
    </ConfirmDialog>

    <Toaster toasts={toasts} onDismiss={dismissToast} />

    <PrintView job={printJob} />
    </>
  );

}
