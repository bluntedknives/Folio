"use client";

import { useEffect, useState } from "react";
import type { ImageHit } from "@/lib/types";
import { ChevronLeftIcon, ChevronRightIcon, ImageIcon, XIcon } from "./icons";

/**
 * The pictures found for a question, under the answer.
 *
 * Every tile carries its author and licence, because an openly licensed image
 * is only usable if the credit travels with it: a student who wants the picture
 * in their own work needs to know what they are allowed to do with it. The
 * viewer shows the full image and links to the page it came from, so the credit
 * can be checked at its source.
 *
 * The images are drawn with plain `<img>` against the source's own URL. They
 * are not proxied: these are public, openly licensed files on Wikimedia and
 * Flickr, and proxying them would mean this app fetching and re-serving content
 * it does not own.
 */
export function Images({ images }: { images: ImageHit[] }) {
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    if (open === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
      if (event.key === "ArrowRight") setOpen((i) => (i === null ? i : (i + 1) % images.length));
      if (event.key === "ArrowLeft") {
        setOpen((i) => (i === null ? i : (i - 1 + images.length) % images.length));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, images.length]);

  if (images.length === 0) return null;

  const current = open === null ? null : images[open];

  return (
    <div className="mt-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-[0.6875rem] font-medium tracking-wide text-ink-500 uppercase">
        <ImageIcon className="h-3.5 w-3.5 text-ink-600" />
        {images.length} image{images.length > 1 ? "s" : ""}
      </div>

      <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {images.map((image, i) => (
          <li key={`${image.thumb}-${i}`} className="min-w-0">
            <button
              type="button"
              onClick={() => setOpen(i)}
              aria-label={`Open ${image.title}`}
              className="group block w-full overflow-hidden rounded-lg border border-stroke bg-ink-150"
            >
              <span className="relative block aspect-[4/3] overflow-hidden bg-ink-250">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image.thumb}
                  alt={image.title}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </span>
            </button>
            <p className="mt-1 truncate text-[0.625rem] leading-tight text-ink-450">
              {image.credit} · {image.license}
            </p>
          </li>
        ))}
      </ul>

      {current && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={current.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setOpen(null)}
        >
          <div
            className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-stroke bg-ink-100"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative flex items-center justify-center bg-black/40">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={current.url}
                alt={current.title}
                className="max-h-[65vh] w-auto max-w-full object-contain"
              />
              <button
                type="button"
                onClick={() => setOpen(null)}
                aria-label="Close image"
                className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-lg bg-black/50 text-white/90 hover:bg-black/70"
              >
                <XIcon className="h-4 w-4" />
              </button>
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setOpen((i) => (i === null ? i : (i - 1 + images.length) % images.length))}
                    aria-label="Previous image"
                    className="absolute top-1/2 left-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg bg-black/50 text-white/90 hover:bg-black/70"
                  >
                    <ChevronLeftIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen((i) => (i === null ? i : (i + 1) % images.length))}
                    aria-label="Next image"
                    className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg bg-black/50 text-white/90 hover:bg-black/70"
                  >
                    <ChevronRightIcon className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-3.5 py-2.5">
              <p className="min-w-0 flex-1 truncate text-[0.8125rem] text-ink-800">{current.title}</p>
              <p className="max-w-full truncate text-[0.6875rem] text-ink-500" title={current.credit}>
                {current.credit} · {current.license} · {current.site}
              </p>
              <a
                href={current.page}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[0.6875rem] font-medium text-ink-700 underline decoration-stroke-strong underline-offset-2 hover:text-ink-900"
              >
                Open source page
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
