/** Result list: icon tile + name + subtitle + right-aligned distance (bold). */
import { useTranslation } from 'react-i18next';
import { canDownload, PAYMENTS_ON } from '../lib/billing';
import { Download, MapPinOff } from 'lucide-react';
import { chooseDestination, goGetMap, hitSubtitle, hitTitle } from '../lib/actions';
import { formatDistance } from '../lib/format';
import { useApp } from '../store/appStore';
import { hitStyle } from './icons';

/** Names of the states on this phone, e.g. "Maryland and Virginia". */
function useInstalledNames(): string {
  const { t } = useTranslation();
  const pack = useApp((s) => s.pack);
  const names = pack.status === 'ready' ? pack.regions.map((r) => r.manifest.name).sort((a, b) => a.localeCompare(b)) : [];
  if (names.length <= 1) return names[0] ?? '';
  return t('search.listJoin', { list: names.slice(0, -1).join(', '), last: names[names.length - 1] });
}

/** The search is for a state whose map isn't on the phone: say so kindly and offer it. */
function OutsideMaps({ region }: { region: { id: string; name: string } }) {
  const { t } = useTranslation();
  const have = useInstalledNames();
  const online = useApp((s) => s.online);
  return (
    <div role="status" data-testid="outside-maps" className="mb-3 flex flex-col gap-2 rounded-card border border-accent-soft-border bg-accent-soft p-[14px]">
      <p className="flex items-center gap-2 text-[15px] font-semibold text-text">
        <MapPinOff size={18} strokeWidth={2.2} className="shrink-0 text-warning" aria-hidden />
        {t('search.outside.title', { region: region.name })}
      </p>
      <p className="text-[13px] leading-relaxed text-text-2">
        {have ? t('search.outside.body', { region: region.name, have }) : t('search.outside.bodyNone', { region: region.name })}
      </p>
      {!online && <p className="text-[12px] text-text-muted">{t('search.outside.needInternet')}</p>}
      <button type="button" onClick={() => goGetMap(region.name, online ? region.id : undefined)} data-testid="get-missing-map"
        className="mt-1 flex h-12 items-center justify-center gap-2 rounded-[12px] bg-accent text-[15px] font-bold text-on-accent disabled:opacity-50">
        <Download size={18} strokeWidth={2.4} aria-hidden /> {t('search.outside.get', { region: region.name })}
      </button>
      {PAYMENTS_ON && canDownload(region.id) !== 'ok' && (
        <p className="text-center text-[12px] text-text-muted">{t('search.outside.planFirst', { region: region.name })}</p>
      )}
    </div>
  );
}

/** Nothing found, and no state named: maybe it's just somewhere the phone has no map for. */
function NotInMaps() {
  const { t } = useTranslation();
  const have = useInstalledNames();
  return (
    <div className="flex flex-col items-center gap-2 px-1 py-6 text-center" data-testid="no-results">
      <p className="text-[15px] font-semibold text-text">{t('search.noResults')}</p>
      {have && <p className="text-[13px] leading-relaxed text-text-muted">{t('search.notInMaps', { have })}</p>}
      <button type="button" onClick={() => goGetMap()} className="mt-1 h-11 rounded-[12px] border border-border bg-surface px-4 text-[13px] font-semibold text-accent-text">
        {t('search.addState')}
      </button>
    </div>
  );
}

export function SearchResults() {
  const { t, i18n } = useTranslation();
  const results = useApp((s) => s.results);
  const query = useApp((s) => s.query);
  const note = useApp((s) => s.searchNote);
  if (results.length === 0) {
    if (query.trim().length < 2) return null;
    return note?.outside ? <OutsideMaps region={note.outside} /> : <NotInMaps />;
  }
  return (
    <>
    {note?.outside && <OutsideMaps region={note.outside} />}
    {note && (note.corrected || note.close) && (
      <p className="mb-2 text-[13px] text-text-muted" data-testid="search-note">
        {note.corrected ? t('search.showingFor', { text: note.corrected }) : t('search.closeMatches')}
      </p>
    )}
    <ul aria-label={t('search.resultsLabel')} className="flex flex-col gap-2" data-testid="search-results">
      {results.map((h) => {
        const { Icon, tile } = hitStyle(h);
        return (
          <li key={h.id}>
            <button
              type="button"
              onClick={() => chooseDestination({ name: hitTitle(h), subtitle: hitSubtitle(h), point: [h.lon, h.lat] })}
              className="flex min-h-[64px] w-full items-center gap-3 rounded-card border border-border bg-surface p-[14px] text-left"
            >
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-[12px] ${tile}`} aria-hidden>
                <Icon size={22} strokeWidth={2.2} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-text">{hitTitle(h)}</span>
                <span className="block truncate text-[13px] text-text-2">
                  {t(`search.kind.${h.kind}`)}{hitSubtitle(h) ? ` · ${hitSubtitle(h)}` : ''}
                </span>
              </span>
              {h.distance !== undefined && (
                <span className="shrink-0 text-[15px] font-bold text-text">{formatDistance(h.distance, t, i18n.language)}</span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
    </>
  );
}
