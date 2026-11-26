/** Drive / walk segmented toggle. */
import { Car, Footprints } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TravelMode } from '../routing/snap';

export function ModeToggle({ mode, onChange }: { mode: TravelMode; onChange: (m: TravelMode) => void }) {
  const { t } = useTranslation();
  const options: { id: TravelMode; Icon: typeof Car }[] = [{ id: 'drive', Icon: Car }, { id: 'walk', Icon: Footprints }];
  return (
    <div role="radiogroup" aria-label={t('route.title')} className="grid grid-cols-2 gap-1 rounded-[12px] border border-border bg-bg p-1">
      {options.map(({ id, Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={mode === id}
          onClick={() => onChange(id)}
          className={`flex h-11 items-center justify-center gap-2 rounded-[10px] text-[15px] font-semibold ${
            mode === id ? 'bg-surface-2 text-accent-text' : 'text-text-muted'
          }`}
        >
          <Icon size={20} strokeWidth={2.2} aria-hidden />
          {t(`route.${id}`)}
        </button>
      ))}
    </div>
  );
}
