"use client";

import AIReasoning from "./kokonutui/ai-reasoning";

/**
 * Chain-of-thought panel. Reasoning models emit `reasoning_content` before
 * the answer, so Kokonut's reasoning chain drives it: the thought streams
 * while the model is still thinking, then the chain folds into a duration
 * once the answer starts.
 */
export function Thinking({
  text,
  streaming,
  answerStarted,
}: {
  text: string;
  streaming: boolean;
  answerStarted: boolean;
}) {
  if (!text.trim()) return null;

  return (
    <div className="mb-3">
      <AIReasoning
        steps={[{ id: "thought", kind: "thought", text }]}
        streaming={streaming && !answerStarted}
        seconds={estimateSeconds(text)}
      />
    </div>
  );
}

/** Rough read-time estimate, capped so it never looks absurd. */
function estimateSeconds(text: string): number {
  return Math.min(99, Math.max(1, Math.round(text.length / 220)));
}
