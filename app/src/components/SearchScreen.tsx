/**
 * Full-screen search view on phones. It sits under the (still focused) search bar and fills
 * exactly the space above the on-screen keyboard (visual viewport), so results are never
 * hidden. Scrolling the list hides the keyboard to show more results; tapping the field
 * brings it back.
 */
import { useTranslation } from 'react-i18next';
import { useApp } from '../store/appStore';
import { Recents } from './Recents';
import { SearchResults } from './SearchResults';

const hideKeyboard = () => (document.activeElement as HTMLElement | null)?.blur?.();

export function SearchScreen() {
  const { t } = useTranslation();
  const typing = useApp((s) => s.query.trim().length >= 2);
  return (
    <section aria-label={t('search.resultsLabel')} data-testid="search-screen"
      className="anim-fade fixed inset-x-0 top-0 z-30 flex flex-col bg-bg"
      style={{ height: 'var(--vvh, 100dvh)' }}>
      {/* Room for the search bar, which stays on top (same input, keyboard stays open). */}
      <div className="safe-top shrink-0" style={{ height: 'calc(max(env(safe-area-inset-top), 12px) + 64px)' }} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4"
        onTouchMove={hideKeyboard} onWheel={hideKeyboard}>
        {typing ? <SearchResults /> : (
          <div className="flex flex-col gap-3">
            <Recents />
            <p className="text-[13px] text-text-muted">{t('search.hint')}</p>
          </div>
        )}
      </div>
    </section>
  );
}
