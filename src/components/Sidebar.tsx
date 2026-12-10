"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { ConversationSummary } from "@/lib/store";
import { clearAll, storedBytes } from "@/lib/store";
import { BRAND } from "@/lib/brand";
import { formatBytes } from "@/lib/attachment";
import { ThemeToggle } from "./ThemeToggle";
import { FolioMark, LockIcon, PlusIcon, SearchIcon, TrashIcon, XIcon } from "./icons";

export function Sidebar({
  conversations,
  activeId,
  open,
  onClose,
  onNew,
  onSelect,
  onDelete,
  onClearAll,
}: {
  conversations: ConversationSummary[];
  activeId: string | null;
  open: boolean;
  onClose: () => void;
  onNew: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}) {
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [used, setUsed] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, query]);

  return (
    <>
      {open && <div onClick={onClose} aria-hidden className="rail-scrim md:hidden" />}
      <aside className="rail" data-open={open} aria-label="Chat history">
        <div className="rail-head">
          <FolioMark className="h-[1.125rem] w-[1.125rem] shrink-0 text-ink-900" />
          <Link href="/" className="rail-brand">
            {BRAND.wordmark}
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="icon-button ml-auto md:hidden"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="rail-body">
          <button type="button" onClick={onNew} className="rail-action">
            <PlusIcon className="h-3.5 w-3.5" />
            New chat
          </button>

          {conversations.length > 0 && (
            <div className="rail-search">
              <SearchIcon />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search chats"
                aria-label="Search chats"
              />
            </div>
          )}

          <p className="rail-label">Recent</p>

          <nav aria-label="Conversations">
            {conversations.length === 0 ? (
              <p className="rail-empty">Nothing saved yet. Chats live in this browser only.</p>
            ) : filtered.length === 0 ? (
              <p className="rail-empty">No chats match “{query}”.</p>
            ) : (
              filtered.map((c) => (
                <div key={c.id} className="rail-item" data-active={c.id === activeId}>
                  <button
                    type="button"
                    onClick={() => onSelect(c.id)}
                    className="rail-item-title"
                    title={c.title}
                  >
                    {c.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(c.id)}
                    aria-label={`Delete ${c.title}`}
                    className="rail-item-del"
                  >
                    <TrashIcon className="h-3 w-3" />
                  </button>
                </div>
              ))
            )}
          </nav>
        </div>

        <div className="rail-foot">
          <p className="rail-note">
            <LockIcon className="h-3 w-3" />
            <span>
              No account, nothing on a server. Chats stay in this browser, and images lose their
              metadata before they are sent.
            </span>
          </p>

          <div className="rail-foot-row">
            <ThemeToggle className="icon-button" />
            {conversations.length > 0 && (
              <div className="ml-auto">
                {confirming ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        clearAll();
                        setConfirming(false);
                        setUsed(0);
                        onClearAll();
                      }}
                      className="rounded-[var(--radius-sm)] border border-danger/40 px-1.5 py-0.5 text-[0.6875rem] text-danger transition-colors hover:bg-danger/10"
                    >
                      Delete all
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirming(false)}
                      className="rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[0.6875rem] text-ink-500 transition-colors hover:text-ink-900"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onMouseEnter={() => setUsed(storedBytes())}
                    onFocus={() => setUsed(storedBytes())}
                    onClick={() => setConfirming(true)}
                    className="rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[0.6875rem] text-ink-450 transition-colors hover:bg-ink-200 hover:text-danger"
                  >
                    Clear data{used > 0 ? ` (${formatBytes(used)})` : ""}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="rail-legal">
            <Link href="/terms">Terms</Link>
            <span aria-hidden>·</span>
            <Link href="/privacy">Privacy</Link>
          </div>
        </div>
      </aside>
    </>
  );
}
