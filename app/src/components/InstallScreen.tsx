/**
 * First run with no pack: download the region once (size shown up front). Phase 2 adds the
 * airplane-mode test; Phase 3 adds the catalog and region choice.
 */
import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatBytes } from '../lib/format';
import { DEFAULT_PACK } from '../pack/config';
import { type PackManifest, packSize } from '../pack/manifest';
import { useApp } from '../store/appStore';

export function InstallScreen({ onInstall }: { onInstall: () => void }) {
  const { t } = useTranslation();
  const pack = useApp((s) => s.pack);
  const [size, setSize] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${DEFAULT_PACK.baseUrl}manifest.json`, { cache: 'no-store' })
      .then((r) => r.json() as Promise<PackManifest>)
      .then((m) => setSize(formatBytes(packSize(m))))
      .catch(() => setSize(null)); // size unknown (offline or no catalog yet)
  }, []);

  const busy = pack.status === 'installing';
  return (
    <main className="safe-top safe-bottom flex min-h-full items-center justify-center bg-bg px-4">
      <div className="flex w-full max-w-[420px] flex-col gap-5">
        <div>
          <p className="label-caps">{t('app.name')}</p>
          <h1 className="mt-2 font-display text-[28px] font-bold leading-tight text-text">{t('install.title')}</h1>
          <p className="mt-3 text-[15px] text-text-2">{size ? t('install.body', { region: DEFAULT_PACK.name, size }) : t('install.bodyNoSize', { region: DEFAULT_PACK.name })}</p>
          <p className="mt-2 text-[13px] text-text-muted">{t('install.wifiHint')}</p>
        </div>
        {!window.isSecureContext && (
          <p role="alert" className="rounded-[12px] border border-info-soft-border bg-info-soft p-3 text-[13px] text-info-soft-text">
            {t('install.insecure')}
          </p>
        )}
        {pack.status === 'error' && window.isSecureContext && (
          <p role="alert" className="rounded-[12px] border border-danger-soft-border bg-danger-soft p-3 text-[13px] text-danger-soft-text">
            {t('install.failed', { error: pack.error })}
          </p>
        )}
        {busy ? (
          <div role="status" className="flex flex-col gap-2">
            <div className="h-3 overflow-hidden rounded-chip bg-surface-2">
              <div className="h-full bg-accent transition-[width]" style={{ width: `${pack.percent}%` }} />
            </div>
            <p className="text-[13px] text-text-2">
              {pack.percent >= 100 ? t('install.verifying') : t('install.progress', { file: pack.file, percent: pack.percent })}
            </p>
          </div>
        ) : (
          <button type="button" onClick={onInstall} data-testid="install-pack"
            className="flex h-14 items-center justify-center gap-2 rounded-[14px] bg-accent text-[16px] font-bold text-on-accent">
            <Download size={22} strokeWidth={2.4} aria-hidden />
            {pack.status === 'error' ? t('install.retry') : t('install.start', { region: DEFAULT_PACK.name })}
          </button>
        )}
        <p className="text-[12px] text-text-muted">{t('map.attribution')}</p>
      </div>
    </main>
  );
}
