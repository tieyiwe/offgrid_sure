/** Top-right status pill: green "Offline ready · Region" when a verified pack is loaded. */
import { useTranslation } from 'react-i18next';
import { useApp } from '../store/appStore';

export function StatusPill() {
  const { t } = useTranslation();
  const pack = useApp((s) => s.pack);
  const ready = pack.status === 'ready';
  return (
    <div
      role="status"
      data-testid="status-pill"
      className={`inline-flex h-9 items-center gap-2 rounded-chip border px-3 text-[13px] font-semibold ${
        ready ? 'border-success-soft-border bg-success-soft text-success-soft-text' : 'border-danger-soft-border bg-danger-soft text-danger-soft-text'
      }`}
    >
      <span aria-hidden className={`h-2 w-2 rounded-full ${ready ? 'bg-success' : 'bg-danger'}`} />
      {ready ? t('status.ready', { region: pack.manifest.name }) : t(pack.status === 'checking' ? 'status.loading' : 'status.noPack')}
    </div>
  );
}
