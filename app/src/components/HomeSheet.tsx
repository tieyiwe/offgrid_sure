/**
 * Home sheet (map tab, nothing selected): Get me home + SOS, "Find help near me" tiles,
 * recent destinations.
 */
import { Droplet, Home, Hospital, Pill, Tent } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getMeHome } from '../lib/actions';
import { useApp } from '../store/appStore';
import { PrepEntry } from './PrepEntry';
import { InstallAppCard } from './InstallAppCard';
import { LocationPrompt } from './LocationPrompt';
import { Recents } from './Recents';
import { UpdateBars } from './UpdateBars';

const TILES = [
  { id: 'hospital', Icon: Hospital, tone: 'bg-danger-soft text-hospital' },
  { id: 'shelter', Icon: Tent, tone: 'bg-success-soft text-success' },
  { id: 'water', Icon: Droplet, tone: 'bg-info-soft text-info' },
  { id: 'pharmacy', Icon: Pill, tone: 'bg-accent-soft text-warning' },
] as const;

export function HomeSheet() {
  const { t } = useTranslation();
  const hasHome = useApp((s) => s.profile.home !== null);
  const positionError = useApp((s) => s.positionError);
  const online = useApp((s) => s.online);
  return (
    <div className="flex flex-col gap-3">
      <LocationPrompt />
      <UpdateBars />
      <div className="flex gap-2">
        <button type="button" onClick={() => void getMeHome()} data-testid="get-me-home"
          className="flex h-14 flex-1 items-center justify-center gap-2 rounded-[14px] bg-accent text-[16px] font-bold text-on-accent">
          <Home size={22} strokeWidth={2.4} aria-hidden /> {hasHome ? t('home.getMeHome') : t('home.setHome')}
        </button>
        <button type="button" onClick={() => useApp.getState().set({ sosOpen: true })} data-testid="open-sos"
          className="h-14 w-24 rounded-[14px] bg-danger font-display text-[18px] font-extrabold text-white">
          SOS
        </button>
      </div>
      <PrepEntry />
      <h3 className="label-caps">{t('home.findHelp')}</h3>
      <div className="grid grid-cols-4 gap-2">
        {TILES.map(({ id, Icon, tone }) => (
          <button key={id} type="button" onClick={() => useApp.getState().set({ tab: 'help', helpCategory: id })}
            className="flex h-[78px] flex-col items-center justify-center gap-1 rounded-card border border-border bg-surface text-[12px] font-semibold text-text-2">
            <span className={`grid h-9 w-9 place-items-center rounded-[10px] ${tone}`} aria-hidden><Icon size={20} strokeWidth={2.2} /></span>
            {t(`help.cat.${id}`)}
          </button>
        ))}
      </div>
      {positionError && online && (
        <p className="rounded-[12px] border border-info-soft-border bg-info-soft p-3 text-[13px] text-info-soft-text">{t(`location.${positionError}`)}</p>
      )}
      <Recents />
      <InstallAppCard compact />
    </div>
  );
}
