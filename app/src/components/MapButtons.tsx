/** 48 px floating map buttons (right side): compass (reset north) and re-center. */
import { Compass, LocateFixed } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { enableCompass } from '../hooks/useCompass';
import { flyTo, resetNorth } from '../map/mapController';
import { useApp } from '../store/appStore';

export function MapButtons({ bearing }: { bearing: number }) {
  const { t } = useTranslation();
  const position = useApp((s) => s.position);
  const btn = 'grid h-12 w-12 place-items-center rounded-[12px] border border-border bg-bg text-text shadow-lg shadow-black/30';
  return (
    <div className="flex flex-col gap-2">
      <button type="button" className={btn} onClick={resetNorth} aria-label={t('map.compass')}>
        <Compass size={22} strokeWidth={2.2} style={{ transform: `rotate(${-bearing - 45}deg)` }} aria-hidden />
      </button>
      <button type="button" className={btn} onClick={() => {
          void enableCompass();
          if (position) flyTo(position, 15);
        }} aria-label={t('map.recenter')}
        disabled={!position} aria-disabled={!position}>
        <LocateFixed size={22} strokeWidth={2.2} className={position ? 'text-info' : 'text-text-muted'} aria-hidden />
      </button>
    </div>
  );
}
