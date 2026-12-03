/** "Download now or wait for Wi-Fi?" (lib/dataPrompt.ts). "Download now" is the main button. */
import { Download, Wifi } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { answerDataPrompt } from '../lib/dataPrompt';
import { formatBytes } from '../lib/format';
import { useApp } from '../store/appStore';

export function DataPrompt() {
  const { t } = useTranslation();
  const p = useApp((s) => s.dataPrompt);
  if (!p) return null;
  const size = p.bytes ? formatBytes(p.bytes) : null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={() => answerDataPrompt(false)}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="dp-title" aria-describedby="dp-body" data-testid="data-prompt"
        onClick={(e) => e.stopPropagation()}
        className="safe-bottom flex w-full max-w-[440px] flex-col gap-3 rounded-card border border-border bg-surface p-[18px]">
        <h2 id="dp-title" className="flex items-center gap-2 text-[18px] font-bold text-text">
          <Wifi size={20} aria-hidden className="text-accent-text" />
          {p.cellular ? t('dataPrompt.titleCellular') : t('dataPrompt.title')}
        </h2>
        <p id="dp-body" className="text-[14px] leading-relaxed text-text-2">
          {size ? t('dataPrompt.size', { size }) + ' ' : ''}{p.cellular ? t('dataPrompt.bodyCellular') : t('dataPrompt.body')}
        </p>
        <button type="button" autoFocus onClick={() => answerDataPrompt(true)} data-testid="download-now"
          className="flex h-14 items-center justify-center gap-2 rounded-[14px] bg-accent text-[16px] font-bold text-on-accent">
          <Download size={20} aria-hidden /> {t('dataPrompt.now')}
        </button>
        <button type="button" onClick={() => answerDataPrompt(false)} data-testid="wait-wifi"
          className="h-12 rounded-[12px] border border-border bg-bg text-[15px] font-semibold text-text">{t('dataPrompt.later')}</button>
      </section>
    </div>
  );
}
