/** Result list: icon tile + name + subtitle + right-aligned distance (bold). */
import { useTranslation } from 'react-i18next';
import { chooseDestination, hitSubtitle, hitTitle } from '../lib/actions';
import { formatDistance } from '../lib/format';
import { useApp } from '../store/appStore';
import { hitStyle } from './icons';

export function SearchResults() {
  const { t, i18n } = useTranslation();
  const results = useApp((s) => s.results);
  const query = useApp((s) => s.query);
  const note = useApp((s) => s.searchNote);
  if (results.length === 0) {
    return query.trim().length >= 2 ? <p className="px-1 py-6 text-center text-[13px] text-text-muted">{t('search.noResults')}</p> : null;
  }
  return (
    <>
    {note && (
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
