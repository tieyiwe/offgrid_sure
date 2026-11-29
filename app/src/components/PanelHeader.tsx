/** Screen header with a back arrow (iPhone has no Back button; Android's also works via backNav). */
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { goBack } from '../lib/backNav';

export function PanelHeader({ title }: { title?: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => goBack()} aria-label={t('nav.back')} data-testid="back"
        className="-ml-2 grid h-11 w-11 shrink-0 place-items-center rounded-[12px] text-text">
        <ArrowLeft size={24} strokeWidth={2.2} />
      </button>
      {title && <h2 className="font-display text-[22px] font-bold text-text">{title}</h2>}
    </div>
  );
}
