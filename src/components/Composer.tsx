"use client";

import { useEffect, useRef, useState } from "react";
import type { Attachment } from "@/lib/types";
import {
  AudioIcon,
  ChevronIcon,
  DocumentIcon,
  GlobeIcon,
  ImageIcon,
  PlayIcon,
  PlotIcon,
  SendIcon,
  StopIcon,
  VideoIcon,
  XIcon,
} from "./icons";
import { findVideoUrl } from "@/lib/youtube";
import { findWebLinks } from "@/lib/urls";
import {
  AttachmentRejected,
  MAX_ATTACHMENTS,
  clipboardHasFiles,
  filesFromClipboard,
  formatBytes,
  readAttachments,
} from "@/lib/attachment";

const ACCEPT =
  "image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif,image/heic,image/heif," +
  "application/pdf,audio/*,video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.m4v,.mov,.webm";

export function Composer({
  disabled,
  streaming,
  modelLabel,
  onSend,
  onStop,
  onOpenPlotter,
}: {
  disabled: boolean;
  streaming: boolean;
  /** Shown in the composer like a model picker, though the route picks it. */
  modelLabel?: string;
  onSend: (text: string, attachments: Attachment[]) => void;
  onStop: () => void;
  onOpenPlotter: () => void;
}) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  async function addFiles(files: File[]) {
    if (!files.length) return;
    const room = MAX_ATTACHMENTS - attachments.length;
    if (room <= 0) {
      setNotice(`At most ${MAX_ATTACHMENTS} attachments per message.`);
      return;
    }
    setBusy(true);
    try {
      const added = await readAttachments(files.slice(0, room));
      setAttachments((prev) => [...prev, ...added].slice(0, MAX_ATTACHMENTS));
      if (files.length > room) setNotice(`Only the first ${MAX_ATTACHMENTS} attachments were added.`);
    } catch (err) {
      setNotice(err instanceof AttachmentRejected ? err.message : "That file could not be read.");
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled) return;
    onSend(trimmed, attachments);
    setText("");
    setAttachments([]);
  }

  const canSend = !disabled && (text.trim().length > 0 || attachments.length > 0);
  // A pasted YouTube link is announced before sending, so it is clear the video
  // will be read rather than just treated as text.
  const video = findVideoUrl(text);
  // Any other link is read as a web page, and said so for the same reason.
  const pages = video ? [] : findWebLinks(text);

  return (
    <div className="w-full">
        {notice && (
          <p className="rise mb-2 flex items-center gap-1.5 text-[0.75rem] text-danger">{notice}</p>
        )}

        {video && (
          <div className="rise mb-2 flex items-center gap-2 rounded-xl border border-stroke bg-ink-150 px-2 py-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`https://i.ytimg.com/vi/${video.id}/default.jpg`}
              alt=""
              className="h-8 w-12 shrink-0 rounded-md object-cover"
            />
            <span className="min-w-0 flex-1 truncate text-[0.75rem] text-ink-700">
              This video will be read
            </span>
            <span className="shrink-0 text-[0.6875rem] text-ink-500">
              title, description and stills
            </span>
          </div>
        )}

        {pages.length > 0 && (
          <div className="rise mb-2 flex items-center gap-2 rounded-xl border border-stroke bg-ink-150 px-2.5 py-1.5">
            <GlobeIcon className="h-3.5 w-3.5 shrink-0 text-ink-600" />
            <span className="min-w-0 flex-1 truncate text-[0.75rem] text-ink-700">
              {pages.length === 1
                ? `Web page will be read: ${pages[0].host}`
                : `${pages.length} web pages will be read`}
            </span>
            <span className="shrink-0 text-[0.6875rem] text-ink-500">its text</span>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {attachments.map((a, i) => (
              <AttachmentChip
                key={`${a.name}-${i}`}
                attachment={a}
                onRemove={() => setAttachments((prev) => prev.filter((_, j) => j !== i))}
              />
            ))}
          </div>
        )}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void addFiles(Array.from(e.dataTransfer.files));
          }}
          className={`composer-card ${dragging ? "is-dragging" : ""}`}
          data-focused={focused}
        >
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              void addFiles(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />

          <textarea
            ref={areaRef}
            value={text}
            rows={1}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onPaste={(e) => {
              // A pasted file takes priority; text paste falls through untouched.
              if (!clipboardHasFiles(e.clipboardData)) return;
              const files = filesFromClipboard(e.clipboardData);
              if (!files.length) return;
              e.preventDefault();
              void addFiles(files);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="Ask about any homework…"
            className="composer-input"
          />

          <div className="composer-row">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={disabled || busy}
              aria-label="Attach a file"
              title="Attach an image, PDF or audio clip"
              className="composer-icon"
            >
              {busy ? <SpinnerDot /> : <PlusIcon className="h-[1.15rem] w-[1.15rem]" />}
            </button>

            <button
              type="button"
              onClick={onOpenPlotter}
              aria-label="Open the plotter"
              title="Plot a graph"
              className="composer-icon"
            >
              <PlotIcon className="h-[1.15rem] w-[1.15rem]" />
            </button>

            <div className="ml-auto flex items-center gap-1">
              {modelLabel && (
                <span className="model-chip" title="Chosen automatically for each message">
                  {modelLabel}
                  <ChevronIcon className="h-3 w-3" />
                </span>
              )}

              {streaming ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop generating"
                  title="Stop"
                  className="composer-send bg-ink-150 text-ink-800 hover:bg-ink-250"
                >
                  <StopIcon className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={submit}
                  disabled={!canSend}
                  aria-label="Send"
                  title="Send"
                  className={`composer-send ${
                    canSend
                      ? "bg-solid text-solid-fg hover:opacity-90 active:scale-95"
                      : "bg-ink-200 text-ink-450"
                  }`}
                >
                  <SendIcon className="h-[1.15rem] w-[1.15rem]" />
                </button>
              )}
            </div>
          </div>
        </div>

      <p className="composer-hint">
        Paste or drop images, PDFs, audio and video. Everything stays on this device.
      </p>
    </div>
  );
}

/**
 * One attached file. Images preview, videos show their poster frame with a play
 * badge, and everything else gets a labelled chip.
 */
function AttachmentChip({
  attachment,
  onRemove,
}: {
  attachment: Attachment;
  onRemove: () => void;
}) {
  const [broken, setBroken] = useState(false);
  const isVideo = attachment.kind === "video";
  const showPreview =
    (attachment.kind === "image" || (isVideo && attachment.poster)) && !broken;
  const previewSrc = isVideo ? attachment.poster : attachment.dataUrl;

  return (
    <div className="rise group relative flex items-center gap-2.5 overflow-hidden rounded-xl border border-stroke bg-ink-150 py-1.5 pr-8 pl-1.5">
      {showPreview && previewSrc ? (
        <span className="relative shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewSrc}
            alt={attachment.name}
            onError={() => setBroken(true)}
            className="h-10 w-10 rounded-lg object-cover"
          />
          {isVideo && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-black/35">
              <PlayIcon className="h-3.5 w-3.5 text-white" />
            </span>
          )}
        </span>
      ) : (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ink-250 text-ink-700">
          {attachment.kind === "audio" ? (
            <AudioIcon className="h-4 w-4" />
          ) : attachment.kind === "document" ? (
            <DocumentIcon className="h-4 w-4" />
          ) : attachment.kind === "video" ? (
            <VideoIcon className="h-4 w-4" />
          ) : (
            <ImageIcon className="h-4 w-4" />
          )}
        </span>
      )}

      <span className="min-w-0">
        <span className="block max-w-[11rem] truncate text-[0.75rem] font-medium text-ink-800">
          {attachment.name}
        </span>
        <span className="block text-[0.6875rem] text-ink-500">
          {attachment.kind === "document" && attachment.pages
            ? `${attachment.pages} page${attachment.pages > 1 ? "s" : ""} · `
            : ""}
          {isVideo && attachment.duration
            ? `${formatDuration(attachment.duration)} · ${formatBytes(attachment.bytes)}`
            : formatBytes(attachment.bytes)}
        </span>
      </span>

      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${attachment.name}`}
        className="absolute top-1/2 right-1.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-ink-250 hover:text-ink-900"
      >
        <XIcon className="h-3 w-3" />
      </button>
    </div>
  );
}

/** Minutes and seconds, for a clip length. */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      aria-hidden
      className={className}
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/** Small rotating ring shown on the attach button while a file is being read. */
function SpinnerDot() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      aria-hidden
      className="spin h-[1.05rem] w-[1.05rem]"
    >
      <circle cx="12" cy="12" r="8.5" opacity="0.25" />
      <path d="M20.5 12a8.5 8.5 0 0 0-8.5-8.5" />
    </svg>
  );
}
