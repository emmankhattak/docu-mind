"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Ellipsis, MessageSquare, Pencil, Search, Trash2, X } from "lucide-react";
import type { Conversation } from "../lib/types";

type Props = {
  conversations: Conversation[];
  activeId: number | null;
  /** A conversation whose answer is still streaming; it can't be deleted yet. */
  lockedId: number | null;
  onOpen: (id: number) => void;
  /** Resolves true when the rename was saved. */
  onRename: (id: number, title: string) => Promise<boolean>;
  /** Asks for confirmation; the parent does the actual delete. */
  onDelete: (conversation: Conversation) => void;
};

const GROUPS = ["Today", "Previous 7 days", "Older"] as const;
const DAY_MS = 86_400_000;

function groupOf(conversation: Conversation, startOfToday: number): (typeof GROUPS)[number] {
  const stamp = conversation.updated_at || conversation.created_at;
  const time = stamp ? new Date(stamp).getTime() : NaN;
  if (Number.isNaN(time)) return "Older"; // conversations from before timestamps existed
  if (time >= startOfToday) return "Today";
  if (time >= startOfToday - 7 * DAY_MS) return "Previous 7 days";
  return "Older";
}

export default function ConversationList({ conversations, activeId, lockedId, onOpen, onRename, onDelete }: Props) {
  const [query, setQuery] = useState("");
  const [menuId, setMenuId] = useState<number | null>(null);
  const [menuUp, setMenuUp] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const committing = useRef(false);
  const cancelled = useRef(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? conversations.filter(c => c.title.toLowerCase().includes(q)) : conversations;
  }, [conversations, query]);

  const groups = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return GROUPS.map(label => ({ label, items: filtered.filter(c => groupOf(c, startOfToday) === label) }))
      .filter(group => group.items.length > 0);
  }, [filtered]);

  // Close the open menu on an outside click or Escape, and focus its first item.
  useEffect(() => {
    if (menuId === null) return;
    const wrapper = document.querySelector(`[data-menu-for="${menuId}"]`);
    wrapper?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    const onPointer = (event: MouseEvent) => {
      if (!wrapper?.contains(event.target as Node)) setMenuId(null);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuId(null);
      wrapper?.querySelector<HTMLButtonElement>("[data-menu-trigger]")?.focus();
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuId]);

  function toggleMenu(id: number, trigger: HTMLElement) {
    if (menuId === id) {
      setMenuId(null);
      return;
    }
    // Open upwards when there isn't room below (e.g. the last chats in the list).
    setMenuUp(trigger.getBoundingClientRect().bottom + 120 > window.innerHeight);
    setMenuId(id);
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? index + 1 : index - 1;
    items[(next + items.length) % items.length]?.focus();
  }

  function startRename(conversation: Conversation) {
    setMenuId(null);
    cancelled.current = false;
    setDraft(conversation.title);
    setEditingId(conversation.id);
  }

  async function commitRename(conversation: Conversation) {
    if (committing.current || cancelled.current) return;
    const title = draft.replace(/\s+/g, " ").trim();
    if (!title || title === conversation.title) {
      setEditingId(null);
      return;
    }
    committing.current = true;
    setSaving(true);
    await onRename(conversation.id, title);
    committing.current = false;
    setSaving(false);
    setEditingId(null);
  }

  if (conversations.length === 0) {
    return <p className="side-empty">No conversations yet. Your questions and answers will be saved here.</p>;
  }

  return (
    <div className="conv-list">
      <div className="conv-search">
        <Search size={15} className="conv-search-icon" aria-hidden="true" />
        <input
          type="search"
          value={query}
          placeholder="Search chats"
          aria-label="Search conversations by title"
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Escape") setQuery("");
          }}
        />
        {query && (
          <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => setQuery("")}>
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      {filtered.length === 0 && <p className="side-empty">No chats match “{query.trim()}”.</p>}

      {groups.map(group => (
        <div className="conv-group" key={group.label}>
          <div className="conv-group-label">{group.label}</div>
          <ul>
            {group.items.map(conversation => {
              const active = conversation.id === activeId;
              const editing = conversation.id === editingId;
              const menuOpen = conversation.id === menuId;
              return (
                <li
                  key={conversation.id}
                  className={"conv-item" + (active ? " active" : "") + (menuOpen ? " menu-open" : "")}
                >
                  {editing ? (
                    <input
                      className="conv-rename"
                      value={draft}
                      maxLength={120}
                      disabled={saving}
                      aria-label="New name for this chat"
                      autoFocus
                      onFocus={event => event.target.select()}
                      onChange={event => setDraft(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === "Enter") void commitRename(conversation);
                        if (event.key === "Escape") {
                          cancelled.current = true;
                          setEditingId(null);
                        }
                      }}
                      onBlur={() => void commitRename(conversation)}
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        className="conv-open"
                        title={conversation.title}
                        aria-current={active ? "true" : undefined}
                        onClick={() => onOpen(conversation.id)}
                      >
                        <MessageSquare size={15} aria-hidden="true" />
                        <span>{conversation.title}</span>
                      </button>
                      <span className="conv-menu-wrap" data-menu-for={conversation.id}>
                        <button
                          type="button"
                          className="icon-btn conv-menu-btn"
                          data-menu-trigger
                          aria-label={`Options for chat “${conversation.title}”`}
                          aria-haspopup="menu"
                          aria-expanded={menuOpen}
                          onClick={event => toggleMenu(conversation.id, event.currentTarget)}
                        >
                          <Ellipsis size={16} aria-hidden="true" />
                        </button>
                        {menuOpen && (
                          <div className={"conv-menu" + (menuUp ? " up" : "")} role="menu" aria-label="Chat options" onKeyDown={onMenuKeyDown}>
                            <button type="button" role="menuitem" onClick={() => startRename(conversation)}>
                              <Pencil size={15} aria-hidden="true" /> Rename
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="danger"
                              disabled={lockedId === conversation.id}
                              title={lockedId === conversation.id ? "Wait for the answer to finish" : undefined}
                              onClick={() => {
                                setMenuId(null);
                                onDelete(conversation);
                              }}
                            >
                              <Trash2 size={15} aria-hidden="true" /> Delete chat
                            </button>
                          </div>
                        )}
                      </span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
