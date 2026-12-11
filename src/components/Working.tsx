"use client";

import AITextLoading from "./kokonutui/ai-text-loading";

/**
 * Kokonut's text loading: a wave through the letters, with the elapsed
 * seconds beside it so a slow reply never looks stuck.
 */
export function Working({ label }: { label: string }) {
  return (
    <AITextLoading
      texts={[label]}
      label={label}
      showElapsed
      className="justify-start gap-2 text-[0.8125rem] font-medium text-ink-600"
    />
  );
}
