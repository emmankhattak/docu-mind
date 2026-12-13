"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import type { Msg } from "../lib/types";
import { normalizeCitations } from "../lib/utils";

export type PrintJob = { title: string; messages: Msg[] };

/**
 * Print-only rendering of a conversation (or one question and answer). The
 * page hides the app and shows this while the browser's print dialog is open,
 * so "Save as PDF" produces a clean, formatted document with no pop-up window.
 */
export default function PrintView({ job }: { job: PrintJob | null }) {
  if (!job) return null;
  let question = 0;

  return (
    <div className="print-view">
      <header className="print-header">
        <div className="print-brand">DocuMind · Research report</div>
        <h1>{job.title}</h1>
        <p className="print-meta">Exported {new Date().toLocaleString()}</p>
      </header>
      {job.messages.map((message, index) => {
        if (!message.content.trim()) return null;
        if (message.role === "user") {
          question += 1;
          return (
            <section key={index} className="print-question">
              <h2>Question {question}</h2>
              <p>{message.content}</p>
            </section>
          );
        }
        return (
          <section key={index} className="print-answer">
            <h3>Answer</h3>
            <div className="print-markdown">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                {normalizeCitations(message.content)}
              </ReactMarkdown>
            </div>
            {!!message.citations?.length && (
              <div className="print-sources">
                <h4>Sources</h4>
                <ul>
                  {message.citations.map((source, i) => (
                    <li key={i}>
                      {source.marker} {source.filename}, page {source.page}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
