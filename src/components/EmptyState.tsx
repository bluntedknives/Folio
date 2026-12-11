"use client";

import type { ReactNode } from "react";
import { BRAND } from "@/lib/brand";

const STARTERS = [
  {
    title: "Solve it step by step",
    body: "Show the full working for this problem, no skipped algebra.",
  },
  {
    title: "Explain the concept",
    body: "Explain this like I have never seen it before, then give one example.",
  },
  {
    title: "Check my answer",
    body: "Here is my attempt. Find the mistake and tell me what to fix.",
  },
  {
    title: "Make a presentation",
    body: "Create an 8-slide presentation on the causes of World War I, with speaker notes.",
  },
];

/**
 * The composer sits in the middle of the page while the chat is empty, and
 * drops to the bottom once there is something to read above it.
 */
export function EmptyState({
  onPick,
  composer,
}: {
  onPick: (text: string) => void;
  composer?: ReactNode;
}) {
  return (
    <div className="empty-wrap">
      <div className="mx-auto w-full max-w-[42rem]">
        <h1 className="greeting rise">{BRAND.tagline}</h1>

        <div className="mt-6">{composer}</div>

        <div className="mt-7">
          <p className="px-1 pb-2 text-[0.75rem] font-medium text-ink-600">Suggested</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {STARTERS.map((s, i) => (
              <button
                key={s.title}
                type="button"
                onClick={() => onPick(s.body)}
                style={{ animationDelay: `${60 + i * 40}ms` }}
                className="suggest-chip rise"
              >
                <span className="suggest-title">{s.title}</span>
                <span className="suggest-sub">{s.body}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
