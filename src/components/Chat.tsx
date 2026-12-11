"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Attachment, ChatMessage, Conversation } from "@/lib/types";
import { getModel, routeFor } from "@/lib/models";
import { ChatError, streamChat } from "@/lib/api";
import { findVideoUrl } from "@/lib/youtube";
import {
  deleteConversation as removeConversation,
  deriveTitle,
  emptyConversation,
  listConversations,
  newId,
  readConversation,
  ready as storeReady,
  writeConversation,
  type ConversationSummary,
} from "@/lib/store";
import { conversationToMarkdown, downloadText, safeFilename } from "@/lib/export";
import { Sidebar } from "./Sidebar";
import { MessageBubble } from "./Message";
import Link from "next/link";
import AIComposer, { type ComposerSource } from "@/components/kokonutui/ai-composer";
import { ACCEPT, MAX_ATTACHMENTS, readAttachments } from "@/lib/attachment";
import { EmptyState } from "./EmptyState";
import { Plotter } from "./Plotter";
import { StudyMode } from "./StudyMode";
import { Settings } from "./Settings";
import { useMediaQuery } from "@/lib/use-media-query";
import {
  ArrowDownIcon,
  DownloadIcon,
  PanelIcon,
  PlotIcon,
  ScreenIcon,
  SpinnerIcon,
} from "./icons";

/** True when the most recent user turn carried anything the model must read. */
function lastTurnWasMultimodal(messages: ChatMessage[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      const m = messages[i];
      return (m.attachments ?? []).length > 0 || Boolean(findVideoUrl(m.content));
    }
  }
  return false;
}

/** Longest slice of an earlier chat worth spending context on. */
const EARLIER_CHAT_LIMIT = 4000;

/**
 * Folds the chats an @-mention pulled in into the prompt, so the model reads
 * them as quoted context rather than as part of the question.
 */
function withEarlierChats(text: string, chats: Conversation[]): string {
  if (!chats.length) return text;
  const blocks = chats.map((chat) => {
    const body = conversationToMarkdown(chat).slice(0, EARLIER_CHAT_LIMIT);
    return `Earlier chat, "${chat.title}":\n\n${body}\n\n(end of that chat)`;
  });
  return `${blocks.join("\n\n")}\n\n${text}`;
}

/**
 * True when the most recent user turn carried a clip. A follow-up about that
 * clip still needs the model that can watch it, and the same working label.
 */
function lastTurnHadVideo(messages: ChatMessage[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      return (messages[i].attachments ?? []).some((a) => a.kind === "video");
    }
  }
  return false;
}

export function Chat() {
  const [hydrated, setHydrated] = useState(false);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [summaries, setSummaries] = useState<ConversationSummary[]>([]);
  // Open by default on desktop, as Open WebUI ships it; closed on phones where
  // the panel would cover the conversation.
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [sidebarChoice, setSidebarChoice] = useState<boolean | null>(null);
  const sidebarOpen = sidebarChoice ?? isDesktop;
  const [plotterOpen, setPlotterOpen] = useState(false);
  const [studyOpen, setStudyOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [working, setWorking] = useState<string>("Thinking");
  const [pinned, setPinned] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const latest = useRef<Conversation | null>(null);

  // Open the most recent chat once the store has hydrated. The model is chosen
  // per message, so there is nothing else to restore.
  //
  // Hydration must not clobber work the user has already started: typing, or
  // pressing New chat, before the store is ready would otherwise be silently
  // replaced by the most recent stored chat and an empty record saved over it.
  useEffect(() => {
    let cancelled = false;
    void storeReady().then(() => {
      if (cancelled) return;
      const list = listConversations();
      setSummaries(list);
      setConversation((current) => {
        if (current) return current;
        const mostRecent = list[0] ? readConversation(list[0].id) : null;
        return mostRecent ?? emptyConversation();
      });
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persistence: a stream changes the conversation on every token, and
  // re-encoding the whole record (images included) each time would stutter, so
  // writes are debounced while streaming. Once the stream stops the write is
  // immediate: a reload right after a reply must not lose the reply, and the
  // `pagehide` flush cannot be relied on, since an IndexedDB write started
  // there may not finish before the page is torn down.
  useEffect(() => {
    if (!hydrated || !conversation) return;
    latest.current = conversation;
    if (!streaming) {
      writeConversation(conversation);
      setSummaries(listConversations());
      return;
    }
    const timer = window.setTimeout(() => {
      writeConversation(conversation);
      setSummaries(listConversations());
    }, 400);
    return () => window.clearTimeout(timer);
  }, [conversation, hydrated, streaming]);

  // Flush the pending write if the tab closes mid-stream.
  useEffect(() => {
    const flush = () => {
      if (latest.current) writeConversation(latest.current);
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  const messages = useMemo(() => conversation?.messages ?? [], [conversation]);

  // Keep the view pinned to the bottom while a reply streams.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && pinnedRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    pinnedRef.current = atBottom;
    setPinned(atBottom);
  }

  function scrollToBottom() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    pinnedRef.current = true;
    setPinned(true);
  }

  /**
   * Runs one assistant turn against `history` and streams it into the message
   * with id `assistantId`. Shared by send and regenerate.
   */
  const runTurn = useCallback(
    async (
      history: ChatMessage[],
      assistantId: string,
      model: string,
      label: string,
      query: string,
    ) => {
      setWorking(label);
      setStreaming(true);
      pinnedRef.current = true;
      setPinned(true);
      const controller = new AbortController();
      abortRef.current = controller;

      // Patches only the assistant turn by id, so switching chats mid-stream
      // cannot leak tokens into another conversation.
      const patch = (update: (m: ChatMessage) => ChatMessage) => {
        setConversation((current) => {
          if (!current) return current;
          return {
            ...current,
            updatedAt: Date.now(),
            messages: current.messages.map((m) => (m.id === assistantId ? update(m) : m)),
          };
        });
      };

      let answered = false;
      try {
        await streamChat(model, history, query, controller.signal, {
          onReasoning: (delta: string) =>
            patch((m) => ({ ...m, reasoning: (m.reasoning ?? "") + delta })),
          onContent: (delta: string) => {
            if (delta) answered = true;
            patch((m) => ({ ...m, content: m.content + delta }));
          },
          onSources: (sources) => {
            if (sources.length) patch((m) => ({ ...m, sources }));
          },
          onImages: (images) => {
            if (images.length) patch((m) => ({ ...m, images }));
          },
          onDone: () => {},
        });
        // A reasoning model can spend its whole budget on chain-of-thought and
        // stop before the answer starts. Surface that instead of an empty bubble.
        if (!answered) {
          patch((m) => ({
            ...m,
            error:
              "The model used up its budget thinking and never answered. Try again, or switch to a non-reasoning model.",
          }));
        }
      } catch (err) {
        if (controller.signal.aborted) {
          patch((m) => (m.content.trim() ? m : { ...m, error: "Stopped." }));
        } else {
          patch((m) => ({
            ...m,
            error: err instanceof ChatError ? err.message : "Something went wrong. Try again.",
          }));
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [],
  );

  /**
   * `prompt` is what the model reads when it differs from what the user sees,
   * as when an @-mentioned chat is folded in as context.
   */
  const send = useCallback(
    async (text: string, attachments: Attachment[], prompt = text) => {
      if (!conversation) return;

      // A follow-up question about a photo still needs the photo, so keep the
      // vision model in play for the turn after one too.
      const hasVideo =
        attachments.some((a) => a.kind === "video") || lastTurnHadVideo(conversation.messages);
      const hasImages =
        attachments.some((a) => a.kind !== "video") || lastTurnWasMultimodal(conversation.messages);
      const hasAudio = attachments.some((a) => a.kind === "audio");
      const { model, label } = routeFor({ hasImages, hasAudio, hasVideo, prompt });

      const userMessage: ChatMessage = {
        id: newId(),
        role: "user",
        content: text,
        attachments: attachments.length ? attachments : undefined,
        createdAt: Date.now(),
      };
      const assistantId = newId();
      const history = [...conversation.messages, userMessage];

      const next: Conversation = {
        ...conversation,
        title: deriveTitle(history),
        messages: [
          ...history,
          {
            id: assistantId,
            role: "assistant",
            content: "",
            createdAt: Date.now(),
            model,
          },
        ],
        updatedAt: Date.now(),
      };
      setConversation(next);
      // Write the user's message straight away. Waiting for the debounce means
      // a reload in the first second after sending loses the question.
      writeConversation(next);
      setSummaries(listConversations());

      await runTurn(history, assistantId, model, label, prompt);
    },
    [conversation, runTurn],
  );

  /** Re-asks the last user turn, replacing the assistant reply below it. */
  const regenerate = useCallback(async () => {
    if (!conversation || streaming) return;
    const msgs = conversation.messages;

    let lastUser = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === "user") {
        lastUser = i;
        break;
      }
    }
    if (lastUser === -1) return;

    const prompt = msgs[lastUser].content;
    const lastAttachments = msgs[lastUser].attachments ?? [];
    const hasVideo = lastAttachments.some((a) => a.kind === "video");
    const hasImages = lastAttachments.some((a) => a.kind !== "video");
    const hasAudio = lastAttachments.some((a) => a.kind === "audio");
    const { model, label } = routeFor({ hasImages, hasAudio, hasVideo, prompt });

    const history = msgs.slice(0, lastUser + 1);
    const assistantId = newId();
    setConversation({
      ...conversation,
      messages: [
        ...history,
        { id: assistantId, role: "assistant", content: "", createdAt: Date.now(), model },
      ],
      updatedAt: Date.now(),
    });

    await runTurn(history, assistantId, model, label, prompt);
  }, [conversation, runTurn, streaming]);

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const startNew = useCallback(() => {
    abortRef.current?.abort();
    const conv = emptyConversation();
    setConversation(conv);
    // Persist immediately rather than waiting for the debounce, so a new chat
    // that is never typed into still exists in the sidebar after a reload.
    writeConversation(conv);
    setSummaries(listConversations());
    // On desktop the panel is inline and should stay open; on a phone it is a
    // slide-over that has to get out of the way.
    setSidebarChoice(isDesktop ? null : false);
  }, [isDesktop]);

  const select = useCallback((id: string) => {
    abortRef.current?.abort();
    const conv = readConversation(id);
    if (conv) setConversation(conv);
    setSidebarChoice(isDesktop ? null : false);
  }, [isDesktop]);

  const remove = useCallback((id: string) => {
    removeConversation(id);
    setSummaries(listConversations());
    setConversation((current) => (current?.id === id ? emptyConversation() : current));
  }, []);

  const clearEverything = useCallback(() => {
    abortRef.current?.abort();
    setSummaries(listConversations());
    setConversation(emptyConversation());
  }, []);

  const exportChat = useCallback(() => {
    if (!conversation) return;
    downloadText(safeFilename(conversation.title), conversationToMarkdown(conversation));
  }, [conversation]);

  const activeModel = useMemo(() => {
    const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant" && m.model);
    return lastAssistant?.model ? getModel(lastAssistant.model) : undefined;
  }, [messages]);

  const composerSources = useMemo<ComposerSource[]>(
    () =>
      summaries
        .filter((s) => s.id !== conversation?.id)
        .slice(0, 12)
        .map((s) => ({
          id: s.id,
          label: s.title,
          kind: "chat" as const,
          detail: `${s.messageCount} message${s.messageCount === 1 ? "" : "s"}`,
        })),
    [summaries, conversation?.id],
  );

  const canExport = messages.some((m) => m.content.trim());
  const canRegenerate = !streaming && messages.some((m) => m.role === "user");

  // One composer, placed in the middle of the empty page or docked under the
  // conversation. Rendering it twice would duplicate the textarea state.
  const composer = (
    <AIComposer
      className="max-w-none"
      sources={composerSources}
      models={[
        { name: activeModel?.label ?? "Auto", description: "Chosen for each message" },
      ]}
      defaultModel={activeModel?.label ?? "Auto"}
      defaultValue=""
      placeholder="Ask about any homework…"
      accept={ACCEPT}
      maxFiles={MAX_ATTACHMENTS}
      status={streaming ? "streaming" : "ready"}
      onStop={stop}
      onSubmit={async (message) => {
        const earlier = message.sources
          .map((source) => readConversation(source.id))
          .filter((chat): chat is Conversation => Boolean(chat));
        const attachments = message.files.length
          ? await readAttachments(message.files)
          : [];
        await send(message.text, attachments, withEarlierChats(message.text, earlier));
      }}
    />
  );

  return (
    <div className="app-shell">
      {/* First thing in the tab order, so a keyboard user can jump past the
          sidebar and land on the conversation. Hidden until it is focused. */}
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Sidebar
        conversations={summaries}
        activeId={conversation?.id ?? null}
        open={sidebarOpen}
        onOpen={() => setSidebarChoice(true)}
        onClose={() => setSidebarChoice(false)}
        onNew={startNew}
        onSelect={select}
        onDelete={remove}
        onSettings={() => setSettingsOpen(true)}
      />

      <Plotter
        open={plotterOpen}
        onClose={() => setPlotterOpen(false)}
        onAsk={(text) => void send(text, [])}
      />

      <StudyMode open={studyOpen} onClose={() => setStudyOpen(false)} />

      {settingsOpen && (
        <Settings onClose={() => setSettingsOpen(false)} onCleared={clearEverything} />
      )}

      <main id="main" tabIndex={-1} className="relative flex min-w-0 flex-1 flex-col">
        <header className="topbar">
          <button
            type="button"
            onClick={() => setSidebarChoice((prev) => !(prev ?? isDesktop))}
            aria-label={sidebarOpen ? "Hide chats" : "Show chats"}
            title={sidebarOpen ? "Hide chats" : "Show chats"}
            className="topbar-menu"
          >
            <PanelIcon className="h-4 w-4" />
          </button>

          <span className="chat-title">{conversation?.title ?? "New chat"}</span>

          <div className="ml-auto flex items-center gap-1">
            <span
              aria-live="polite"
              className="mr-1 hidden items-center gap-1.5 text-[0.75rem] text-ink-500 sm:flex"
            >
              {streaming ? (
                <>
                  <SpinnerIcon className="spin h-3 w-3 text-brand" />
                  {working}
                </>
              ) : (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-ok" />
                  {activeModel ? activeModel.label : "Ready"}
                </>
              )}
            </span>
            <button
              type="button"
              onClick={exportChat}
              disabled={!canExport}
              aria-label="Export chat as Markdown"
              title="Export as Markdown"
              className="icon-button disabled:opacity-30"
            >
              <DownloadIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPlotterOpen(true)}
              aria-label="Open the plotter"
              title="Plot a graph"
              className="icon-button"
            >
              <PlotIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setStudyOpen(true)}
              aria-label="Open study mode"
              title="Study mode: share your screen"
              className="icon-button"
            >
              <ScreenIcon className="h-4 w-4" />
            </button>
          </div>
        </header>

        {messages.length === 0 ? (
          <div
            ref={scrollRef}
            onScroll={onScroll}
            className="relative flex-1 overflow-y-auto overscroll-contain"
          >
            <EmptyState onPick={(text) => void send(text, [])} composer={composer} />
          </div>
        ) : (
          <>
            <div
              ref={scrollRef}
              onScroll={onScroll}
              className="relative flex-1 overflow-y-auto overscroll-contain"
            >
              <div className="chat-col py-4">
                {messages.map((m, i) => (
                  <MessageBubble
                    key={m.id}
                    message={m}
                    streaming={streaming && i === messages.length - 1}
                    workingLabel={streaming && i === messages.length - 1 ? working : undefined}
                    onAsk={(text) => void send(text, [])}
                    onRegenerate={
                      canRegenerate && i === messages.length - 1
                        ? () => void regenerate()
                        : undefined
                    }
                  />
                ))}
              </div>

              {!pinned && (
                <button
                  type="button"
                  onClick={scrollToBottom}
                  aria-label="Scroll to latest"
                  className="fade sticky bottom-4 left-1/2 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border border-stroke-strong bg-ink-100/90 text-ink-700 shadow-lg backdrop-blur transition-colors hover:text-ink-900"
                >
                  <ArrowDownIcon className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="chat-dock">{composer}</div>
          </>
        )}

        {/*
          A study tool is used by students, so the terms need to be visible
          without being hunted for, and an AI answer needs a visible warning
          that it can be wrong. One quiet line under the composer does both.
        */}
        <p className="chat-notice">
          Answers can be wrong. Check anything that matters.{" "}
          <Link href="/terms" className="legal-link">
            Terms
          </Link>
          {" · "}
          <Link href="/privacy" className="legal-link">
            Privacy
          </Link>
        </p>
      </main>
    </div>
  );
}
