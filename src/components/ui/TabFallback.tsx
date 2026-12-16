/**
 * Quiet placeholder used while a tab's code-split chunk loads.
 * Mirrors the shared page skeleton instead of collapsing the panel height.
 */
export function TabFallback({ label = '正在加载当前页签…' }: { label?: string }) {
  return (
    <div className="tab-loading" role="status" aria-live="polite" aria-busy="true">
      <div className="card skeleton-card" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
