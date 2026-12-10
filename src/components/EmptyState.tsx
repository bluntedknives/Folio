"use client";

import { BRAND } from "@/lib/brand";
import {
  CheckIcon,
  FolioMark,
  PencilIcon,
  PlotIcon,
  SlidesIcon,
  ThoughtIcon,
} from "./icons";

const STARTERS = [
  {
    title: "Solve it step by step",
    body: "Show the full working for this problem, no skipped algebra.",
    icon: PencilIcon,
  },
  {
    title: "Explain the concept",
    body: "Explain this like I have never seen it before, then give one example.",
    icon: ThoughtIcon,
  },
  {
    title: "Check my answer",
    body: "Here is my attempt. Find the mistake and tell me what to fix.",
    icon: CheckIcon,
  },
  {
    title: "Make a presentation",
    body: "Create an 8-slide presentation on the causes of World War I, with speaker notes.",
    icon: SlidesIcon,
  },
];

export function EmptyState({
  onPick,
  onOpenPlotter,
}: {
  onPick: (text: string) => void;
  onOpenPlotter: () => void;
}) {
  return (
    <div className="doc-col">
      <section className="hero">
        <span className="hero-kicker rise">
          <FolioMark className="h-3 w-3" />
          No signup · Nothing stored on a server
        </span>
        <h2 className="hero-title rise" style={{ animationDelay: "40ms" }}>
          {BRAND.tagline}
        </h2>
        <p className="hero-lede rise" style={{ animationDelay: "80ms" }}>
          Paste a question, drop a photo, a PDF or a voice note, or link a YouTube video. Ask for a
          slideshow and get an editable deck you can present or export.
        </p>

        <hr className="hero-rule" />

        <p className="hero-section rise" style={{ animationDelay: "120ms" }}>
          Start with
        </p>

        <div className="card-grid">
          {STARTERS.map((s, i) => (
            <button
              key={s.title}
              type="button"
              onClick={() => onPick(s.body)}
              style={{ animationDelay: `${160 + i * 50}ms` }}
              className="doc-card rise"
            >
              <span className="doc-card-icon">
                <s.icon className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0">
                <span className="doc-card-title">{s.title}</span>
                <span className="doc-card-body">{s.body}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="mt-2">
          <button
            type="button"
            onClick={onOpenPlotter}
            style={{ animationDelay: "360ms" }}
            className="doc-card rise w-full"
          >
            <span className="doc-card-icon">
              <PlotIcon className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0">
              <span className="doc-card-title">Plot it yourself</span>
              <span className="doc-card-body">
                Open the plotter and draw any curve, no question needed.
              </span>
            </span>
          </button>
        </div>

        <div className="callout rise" style={{ animationDelay: "420ms" }}>
          <span className="callout-label">Stays on this device</span>
          <span className="callout-text">
            Images are re-encoded through a canvas first, so EXIF, GPS and camera details are
            stripped before the bytes leave the browser. History is kept in this browser only.
          </span>
        </div>
      </section>
    </div>
  );
}
