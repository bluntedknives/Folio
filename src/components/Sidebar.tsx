"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ConversationSummary } from "@/lib/store";
import { ThemeToggle } from "./ThemeToggle";
import { FolioMark, PanelIcon, SearchIcon, SettingsIcon, TrashIcon } from "./icons";

/**
 * One sidebar, not two. Open WebUI's logo/new-chat/name row, a search field
 * with the command hint, the chat list, and a user row holding theme and
 * settings. Inline and pushing the conversation on desktop; a slide-over on
 * phones, where there is no room to push.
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) {
        onClose();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpen();
        window.setTimeout(() => searchRef.current?.focus(), 80);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpen, onClose]);

  return (
    <>
      <div
        onClick={onClose}
        aria-hidden
        className={`fixed inset-0 z-30 bg-black/25 transition-opacity duration-200 md:hidden ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      <aside className="sidebar-panel" data-open={open} aria-label="Chat history">
        <div className="panel-head">
          <button
            type="button"
            onClick={onNew}
            aria-label="New chat"
            title="New chat"
            className="panel-close"
          >
            <FolioMark className="h-[1.05rem] w-[1.05rem]" />
          </button>
          <span className="panel-brand truncate">Folio</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            title="Close sidebar"
            className="panel-close"
          >
            <PanelIcon className="h-4 w-4" />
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
          <span className="search-kbd" aria-hidden>
            ⌘K
          </span>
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
          <ThemeToggle className="panel-close" />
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
      </aside>
    </>
  );
}
