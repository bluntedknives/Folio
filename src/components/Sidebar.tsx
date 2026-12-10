"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ConversationSummary } from "@/lib/store";
import { ThemeToggle } from "./ThemeToggle";
import {
  FolioMark,
  PencilIcon,
  SearchIcon,
  SettingsIcon,
  TrashIcon,
  XIcon,
} from "./icons";

/**
 * Open WebUI's two-part sidebar: a 42px icon rail pinned to the edge and a
 * 260px panel that slides out beside it holding search, history and the user
 * row. The panel is a place you visit, so the conversation keeps the full width.
 */
export function Sidebar({
  conversations,
  activeId,
  open,
  onOpen,
  onClose,
  onNew,
  onSelect,
  onDelete,
  onSettings,
}: {
  conversations: ConversationSummary[];
  activeId: string | null;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onNew: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onSettings: () => void;
}) {
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      <aside className="rail" aria-label="Folio">
        <button
          type="button"
          onClick={open ? onClose : onOpen}
          aria-label={open ? "Close sidebar" : "Open sidebar"}
          aria-expanded={open}
          className="rail-logo"
        >
          <FolioMark className="h-[1.15rem] w-[1.15rem] text-ink-900" />
        </button>

        <button
          type="button"
          onClick={onNew}
          aria-label="New chat"
          title="New chat"
          className="rail-btn"
        >
          <PencilIcon className="h-[1.1rem] w-[1.1rem]" />
        </button>

        <button
          type="button"
          onClick={onOpen}
          aria-label="Search chats"
          title="Search chats"
          className="rail-btn"
          data-active={open}
        >
          <SearchIcon className="h-[1.1rem] w-[1.1rem]" />
        </button>

        <div className="mt-auto flex flex-col items-center gap-1">
          <ThemeToggle className="rail-btn" />
          <button
            type="button"
            onClick={onSettings}
            aria-label="Settings"
            title="Settings"
            className="rail-btn"
          >
            <SettingsIcon className="h-[1.1rem] w-[1.1rem]" />
          </button>
        </div>
      </aside>

      <div
        onClick={onClose}
        aria-hidden
        className={`fixed inset-0 z-30 bg-black/25 transition-opacity duration-200 md:hidden ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      <div className="rail-panel" data-open={open} role="dialog" aria-label="Chat history">
        <div className="panel-head">
          <button type="button" onClick={onNew} aria-label="New chat" className="panel-close">
            <FolioMark className="h-[1.05rem] w-[1.05rem]" />
          </button>
          <span className="panel-brand truncate">Folio</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="panel-close"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="panel-search">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-[1.15rem] h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search chats"
          />
        </div>

        <p className="panel-label">Chats</p>

        <nav className="flex-1 overflow-y-auto px-2 pb-2">
          {conversations.length === 0 ? (
            <p className="px-2 py-1.5 text-[0.8125rem] leading-relaxed text-ink-500">
              No chats yet. They stay in this browser.
            </p>
          ) : filtered.length === 0 ? (
            <p className="px-2 py-1.5 text-[0.8125rem] text-ink-500">No chats match “{query}”.</p>
          ) : (
            filtered.map((c) => (
              <div key={c.id} className="group relative">
                <button
                  type="button"
                  onClick={() => onSelect(c.id)}
                  data-active={c.id === activeId}
                  className="chat-item w-full pr-8 text-left"
                >
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(c.id)}
                  aria-label={`Delete ${c.title}`}
                  className="absolute top-1/2 right-1 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-ink-500 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-ink-250 hover:text-danger focus-visible:opacity-100"
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </nav>

        <div className="panel-user">
          <span className="user-dot" aria-hidden>
            Y
          </span>
          <span className="min-w-0 flex-1 truncate text-[0.875rem] text-ink-800">You</span>
          <button
            type="button"
            onClick={onSettings}
            aria-label="Settings"
            title="Settings"
            className="panel-close"
          >
            <SettingsIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
    </>
  );
}
