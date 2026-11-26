/**
 * Bottom nav (phone) / nav rail (tablet). Only Map exists in Phase 1; the other tabs are
 * visible so the layout matches the design, and announce that they arrive next phase.
 */
import { LifeBuoy, Map as MapIcon, Package, Route, User } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const TABS = [
  { id: 'map', Icon: MapIcon },
  { id: 'help', Icon: LifeBuoy },
  { id: 'trail', Icon: Route },
  { id: 'packs', Icon: Package },
  { id: 'me', Icon: User },
] as const;

export function NavBar({ variant }: { variant: 'bottom' | 'rail' | 'inline' }) {
  const { t } = useTranslation();
  const layout = variant === 'rail' ? 'flex-col w-[76px] py-3 gap-1' : 'flex-row w-full justify-around';
  return (
    <nav aria-label="Main" className={`flex ${layout} ${variant === 'bottom' ? 'safe-bottom border-t border-border bg-bg' : ''}`}>
      {TABS.map(({ id, Icon }) => {
        const active = id === 'map';
        return (
          <button
            key={id}
            type="button"
            aria-current={active ? 'page' : undefined}
            disabled={!active}
            title={active ? undefined : t('nav.soon')}
            className={`flex min-h-[56px] min-w-[56px] flex-1 flex-col items-center justify-center gap-1 text-[12px] font-semibold ${
              active ? 'text-accent-text' : 'text-text-muted opacity-60'
            } ${variant === 'rail' ? 'flex-none' : ''}`}
          >
            <Icon size={22} strokeWidth={2.2} aria-hidden />
            {t(`nav.${id}`)}
          </button>
        );
      })}
    </nav>
  );
}
