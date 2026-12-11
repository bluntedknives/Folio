"use client";

import { useEffect, useState } from "react";

/**
 * Kokonut's text loading: a wave through the words, with the elapsed seconds
 * beside it so a slow reply never looks stuck.
 */
export function Working({ label }: { label: string }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="flex items-center gap-2 py-1" role="status" aria-live="polite">
      <span className="think-dot" aria-hidden />
      <span className="shimmer-text text-[0.8125rem]">{label}</span>
      {seconds >= 2 && (
        <span className="working-time" aria-hidden>
          {seconds}s
        </span>
      )}
    </div>
  );
}
