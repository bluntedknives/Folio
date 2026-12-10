/** Open WebUI's waiting state: a pulsing dot beside a quiet label. */
export function Working({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 py-1" role="status" aria-live="polite">
      <span className="think-dot" aria-hidden />
      <span className="text-[0.8125rem] text-ink-500">{label}</span>
    </div>
  );
}
