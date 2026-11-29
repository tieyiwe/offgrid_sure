/** What the sheet / side panel shows on each tab. Map tab: navigation > route > results > home. */
import { useApp } from '../store/appStore';
import { HelpPanel } from './HelpPanel';
import { HomeSheet } from './HomeSheet';
import { MePanel } from './MePanel';
import { NavSheet } from './NavSheet';
import { PacksPanel } from './PacksPanel';
import { RoutePanel } from './RoutePanel';
import { SearchResults } from './SearchResults';
import { TrailPanel } from './TrailPanel';

export function PanelContent() {
  const tab = useApp((s) => s.tab);
  const destination = useApp((s) => s.destination);
  const hasResults = useApp((s) => s.results.length > 0 || s.query.trim().length >= 2);
  const navigating = useApp((s) => s.nav !== null);
  // On phones the full-screen search view shows the results; don't render them twice.
  const searchOpen = useApp((s) => s.searchOpen);

  if (tab === 'help') return <HelpPanel />;
  if (tab === 'trail') return <TrailPanel />;
  if (tab === 'packs') return <PacksPanel />;
  if (tab === 'me') return <MePanel />;
  if (navigating) return <NavSheet />;
  if (destination) return <RoutePanel />;
  if (hasResults && !searchOpen) return <SearchResults />;
  return <HomeSheet />;
}
