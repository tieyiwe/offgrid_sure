/** What the bottom sheet / side panel shows: route > search results > idle hint. */
import { useTranslation } from 'react-i18next';
import { setLanguage } from '../i18n';
import { useApp } from '../store/appStore';
import { NavSheet } from './NavSheet';
import { Recents } from './Recents';
import { RoutePanel } from './RoutePanel';
import { SearchResults } from './SearchResults';

export function PanelContent() {
  const { t, i18n } = useTranslation();
  const destination = useApp((s) => s.destination);
  const hasResults = useApp((s) => s.results.length > 0 || s.query.trim().length >= 2);
  const positionError = useApp((s) => s.positionError);
  const navigating = useApp((s) => s.nav !== null);

  if (navigating) return <NavSheet />;
  if (destination) return <RoutePanel />;
  if (hasResults) return <SearchResults />;
  return (
    <div className="flex flex-col gap-3">
      <Recents />
      <p className="text-[15px] text-text-2">{t('app.slogan')}</p>
      <p className="text-[13px] text-text-muted">{t('map.dropPin')}</p>
      {positionError && (
        <p className="rounded-[12px] border border-info-soft-border bg-info-soft p-3 text-[13px] text-info-soft-text">
          {t(`location.${positionError}`)}
        </p>
      )}
      <div className="flex items-center justify-between">
        <span className="label-caps">{t('language')}</span>
        <div className="flex gap-1">
          {(['en', 'fr'] as const).map((l) => (
            <button key={l} type="button" onClick={() => setLanguage(l)} aria-pressed={i18n.language === l}
              className={`h-11 min-w-[52px] rounded-[10px] border px-3 text-[13px] font-bold uppercase ${
                i18n.language === l ? 'border-accent-soft-border bg-accent-soft text-accent-soft-text' : 'border-border bg-surface text-text-muted'
              }`}>
              {l}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
