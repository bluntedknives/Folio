"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { clearAll, storedBytes } from "@/lib/store";
import { formatBytes } from "@/lib/attachment";
import { TEXT_SCALE_KEY, THEME_ANIM_CLASS, THEME_KEY } from "@/lib/theme";
import { XIcon } from "./icons";

type Tab = "general" | "data" | "about";

const TABS: { id: Tab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "data", label: "Data" },
  { id: "about", label: "About" },
];

const SCALES = [
  { value: "0.9375", label: "Small" },
  { value: "1", label: "Default" },
  { value: "1.0625", label: "Large" },
];

/** Settings in Open WebUI's shape: a tab rail on the left, one pane on the right. */
export function Settings({ onClose, onCleared }: { onClose: () => void; onCleared: () => void }) {
  const [tab, setTab] = useState<Tab>("general");
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [scale, setScale] = useState(() => localStorage.getItem(TEXT_SCALE_KEY) ?? "1");
  const [used, setUsed] = useState(() => storedBytes());
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function chooseTheme(next: boolean) {
    const root = document.documentElement;
    root.classList.add(THEME_ANIM_CLASS);
    root.classList.toggle("dark", next);
    window.setTimeout(() => root.classList.remove(THEME_ANIM_CLASS), 240);
    try {
      localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      /* private mode */
    }
    setDark(next);
  }

  function chooseScale(value: string) {
    document.documentElement.style.setProperty("--app-text-scale", value);
    try {
      localStorage.setItem(TEXT_SCALE_KEY, value);
    } catch {
      /* private mode */
    }
    setScale(value);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="settings-card"
        onClick={(e) => e.stopPropagation()}
      >
        <nav className="settings-tabs" aria-label="Settings sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className="settings-tab"
              data-active={tab === t.id}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="settings-body">
          <div className="mb-5 flex items-start justify-between gap-4">
            <h2 className="text-[1.0625rem] font-medium text-ink-900">
              {TABS.find((t) => t.id === tab)?.label}
            </h2>
            <button type="button" onClick={onClose} aria-label="Close settings" className="panel-close">
              <XIcon className="h-4 w-4" />
            </button>
          </div>

          {tab === "general" && (
            <>
              <section className="settings-section">
                <h3 className="settings-h">Appearance</h3>
                <p className="settings-p mb-2.5">Dark is the default. The choice is remembered.</p>
                <div className="segmented" role="group" aria-label="Theme">
                  <button type="button" data-active={!dark} onClick={() => chooseTheme(false)}>
                    Light
                  </button>
                  <button type="button" data-active={dark} onClick={() => chooseTheme(true)}>
                    Dark
                  </button>
                </div>
              </section>

              <section className="settings-section">
                <h3 className="settings-h">Text size</h3>
                <p className="settings-p mb-2.5">Scales every size in the interface.</p>
                <div className="segmented" role="group" aria-label="Text size">
                  {SCALES.map((s) => (
                    <button
                      key={s.value}
                      type="button"
                      data-active={scale === s.value}
                      onClick={() => chooseScale(s.value)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}

          {tab === "data" && (
            <section className="settings-section">
              <h3 className="settings-h">Local storage</h3>
              <p className="settings-p mb-3">
                {used > 0
                  ? `${formatBytes(used)} in this browser. Nothing is stored on a server.`
                  : "Nothing saved in this browser yet."}
              </p>
              {confirming ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      clearAll();
                      setConfirming(false);
                      setUsed(0);
                      onCleared();
                    }}
                    className="rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-[0.8125rem] text-danger transition-colors hover:bg-danger/20"
                  >
                    Delete everything
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className="rounded-lg px-2 py-1.5 text-[0.8125rem] text-ink-600 transition-colors hover:text-ink-900"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={used === 0}
                  onClick={() => setConfirming(true)}
                  className="rounded-lg border border-stroke px-2.5 py-1.5 text-[0.8125rem] text-ink-800 transition-colors hover:bg-ink-100 disabled:opacity-40"
                >
                  Clear local data
                </button>
              )}
            </section>
          )}

          {tab === "about" && (
            <section className="settings-section">
              <h3 className="settings-h">Folio</h3>
              <p className="settings-p mb-3">
                A study workspace: answers with working shown, graphs, slides and screen reading.
                Chats stay in this browser.
              </p>
              <div className="flex items-center gap-2 text-[0.8125rem]">
                <Link href="/terms" className="legal-link">
                  Terms
                </Link>
                <span aria-hidden className="text-ink-400">
                  ·
                </span>
                <Link href="/privacy" className="legal-link">
                  Privacy
                </Link>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
