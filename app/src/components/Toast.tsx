/** Small transient message above the bottom nav (e.g. "Press back again to exit"). */
import { useApp } from '../store/appStore';

export function Toast() {
  const toast = useApp((s) => s.toast);
  if (!toast) return null;
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[96px] z-[70] flex justify-center px-4">
      <p className="anim-fade rounded-chip border border-border bg-surface-2 px-4 py-2.5 text-[13px] font-semibold text-text shadow-lg shadow-black/40">{toast}</p>
    </div>
  );
}
