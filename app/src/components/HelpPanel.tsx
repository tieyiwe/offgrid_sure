/**
 * Nearest help: emergency places sorted by distance, with category chips.
 * Tap a place to route there; Call when the map data has a phone number.
 */
import { Navigation, Phone } from 'lucide-react';
import { dialable } from '../lib/sos';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { goToPlace } from '../lib/actions';
import { formatDistance } from '../lib/format';
import { search } from '../search/searchClient';
import type { HelpCategory, HelpPlace } from '../search/search.worker';
import { useApp } from '../store/appStore';
import { PanelHeader } from './PanelHeader';
import { hitStyle } from './icons';

/** Chips in SPEC order, plus clinics / urgent care right after hospitals. */
export const HELP_CHIPS: { id: string; categories: HelpCategory[] }[] = [
  { id: 'hospital', categories: ['hospital'] },
  { id: 'clinic', categories: ['clinic'] },
  { id: 'shelter', categories: ['shelter'] },
  { id: 'pharmacy', categories: ['pharmacy'] },
  { id: 'water', categories: ['water'] },
  { id: 'fuel', categories: ['fuel'] },
  { id: 'charging', categories: ['charging'] },
  { id: 'police', categories: ['police'] },
  { id: 'fire', categories: ['fire'] },
];

export function HelpPanel() {
  const { t, i18n } = useTranslation();
  const chip = useApp((s) => s.helpCategory);
  const near = useApp((s) => s.position ?? s.mapCenter);
  const [places, setPlaces] = useState<HelpPlace[] | null>(null);
  const [anchor, setAnchor] = useState(near); // don't re-query on every GPS tick

  useEffect(() => {
    if (!anchor && near) setAnchor(near);
  }, [near, anchor]);

  useEffect(() => {
    if (!anchor) return;
    const categories = HELP_CHIPS.find((c) => c.id === chip)?.categories ?? ['hospital'];
    let live = true;
    setPlaces(null);
    // A failed lookup shows "none found" instead of "Loading…" forever.
    void search.nearby({ categories, near: anchor }).then((r) => live && setPlaces(r), () => live && setPlaces([]));
    return () => {
      live = false;
    };
  }, [chip, anchor]);

  return (
    <section className="flex flex-col gap-3" aria-label={t('nav.help')} data-testid="help-panel">
      <PanelHeader title={t('help.title')} />
      <div role="tablist" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {HELP_CHIPS.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={chip === c.id}
            onClick={() => useApp.getState().set({ helpCategory: c.id })}
            className={`h-11 shrink-0 rounded-chip border px-4 text-[13px] font-semibold ${
              chip === c.id ? 'border-accent-soft-border bg-accent-soft text-accent-soft-text' : 'border-border bg-surface text-text-2'}`}>
            {t(`help.cat.${c.id}`)}
          </button>
        ))}
      </div>
      {!anchor && <p className="text-[13px] text-text-muted">{t('help.noLocation')}</p>}
      {anchor && places === null && <p role="status" className="text-[13px] text-text-muted">{t('help.loading')}</p>}
      {places?.length === 0 && <p className="text-[13px] text-text-muted">{t('help.none')}</p>}
      <ul className="flex flex-col gap-2">
        {places?.map((p) => {
          const { Icon, tile } = hitStyle({ ...p, rank: 0 });
          // EV charging shows network, chargers and plugs; others their address.
          const subtitle = p.details || [t(`help.cat.${p.category}`), p.address, p.city].filter(Boolean).join(' · ');
          return (
            <li key={p.id} className="flex items-center gap-3 rounded-card border border-border bg-surface p-[14px]">
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-[12px] ${tile}`} aria-hidden>
                <Icon size={22} strokeWidth={2.2} />
              </span>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => goToPlace({ name: p.name, subtitle, point: [p.lon, p.lat] })}>
                <span className="block truncate text-[15px] font-semibold text-text">{p.name}</span>
                <span className="block truncate text-[13px] text-text-2">{subtitle}</span>
              </button>
              <span className="shrink-0 text-[15px] font-bold text-text">{formatDistance(p.distance, t, i18n.language)}</span>
              {p.phone && (
                <a href={`tel:${dialable(p.phone)}`} aria-label={t('help.call', { name: p.name })}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] border border-success-soft-border bg-success-soft text-success-soft-text">
                  <Phone size={20} strokeWidth={2.2} />
                </a>
              )}
              <button type="button" aria-label={t('help.routeTo', { name: p.name })} onClick={() => goToPlace({ name: p.name, subtitle, point: [p.lon, p.lat] })}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-accent text-on-accent">
                <Navigation size={20} strokeWidth={2.4} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
