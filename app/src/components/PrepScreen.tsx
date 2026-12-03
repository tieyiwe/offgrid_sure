/**
 * Emergency Prep Mode screen: one switch to get ready while there is still signal and power.
 * Turning it on keeps the map data, routes and phone ready; the checklist shows what is left.
 */
import { BatteryMedium, Check, Circle, Minus, Plus, RefreshCw, Route, ShieldCheck, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { retryLocation } from '../hooks/useGeolocation';
import { goToPlace } from '../lib/actions';
import { showToast } from '../lib/backNav';
import { privateLocked, unlockPrivateInfo } from '../lib/privateInfo';
import type { ReadyRoute } from '../lib/prepState';
import { formatDistance, formatDuration } from '../lib/format';
import { buildReadyRoutes, type CheckId, type PrepState, readBattery, readiness, readinessScore, savePrep, SUPPLIES, waterGallons } from '../lib/prep';
import { checkPackUpdate } from '../lib/updates';
import { bboxContains } from '../pack/manifest';
import { packStore } from '../pack/packStore';
import { useApp } from '../store/appStore';

function update(patch: Partial<PrepState>): void {
  const next = { ...useApp.getState().prep, ...patch };
  savePrep(next);
  useApp.getState().set({ prep: next });
}

/** Opens a ready route; the one home asks for the phone lock first, when one is set. */
async function openReadyRoute(r: ReadyRoute, t: (k: string) => string): Promise<void> {
  const home = r.kind === 'home';
  if (home && privateLocked() && !(await unlockPrivateInfo())) {
    showToast(t('home.lockedHome'));
    return;
  }
  goToPlace({ name: r.name, subtitle: t(`prep.kind.${r.kind}`), point: r.point, private: home });
}

/** Finds the nearest hospital and shelter (and home) and routes them, offline. */
async function refreshRoutes(): Promise<boolean> {
  const { position, mapCenter, profile } = useApp.getState();
  const from = position ?? profile.home?.point ?? mapCenter;
  if (!from) return false;
  const readyRoutes = await buildReadyRoutes(from, profile.home);
  update({ readyRoutes, routesFrom: from, routesAt: Date.now() });
  return readyRoutes.length > 0;
}

/** Switches the mode on and does everything the phone can do by itself right away. */
async function turnOn(t: (k: string) => string): Promise<void> {
  update({ active: true, since: Date.now() });
  void packStore.requestPersistence();
  if (navigator.onLine) void checkPackUpdate();
  await refreshRoutes().catch(() => false);
  showToast(t('prep.onToast'));
}

export function PrepScreen() {
  const { t, i18n } = useTranslation();
  const prep = useApp((s) => s.prep);
  const profile = useApp((s) => s.profile);
  const pack = useApp((s) => s.pack);
  const position = useApp((s) => s.position);
  const positionError = useApp((s) => s.positionError);
  const locked = useApp((s) => !!s.profile.lock && !s.unlocked);
  const packUpdates = useApp((s) => s.packUpdates);
  const [battery, setBattery] = useState<{ level: number; charging: boolean } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<'on' | 'routes' | null>(null);

  useEffect(() => {
    const read = () => void readBattery().then(setBattery);
    read();
    const id = setInterval(read, 60_000);
    void navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
    return () => clearInterval(id);
  }, []);

  const where = position ?? profile.home?.point ?? null;
  const regions = pack.status === 'ready' ? pack.regions : [];
  const checks = useMemo(() => readiness({
    profile,
    prep,
    mapCovers: where ? regions.some((r) => bboxContains(r.manifest, where[0], where[1])) : regions.length > 0,
    updateWaiting: Object.values(packUpdates).some((u) => u.status === 'available'),
    locationOk: position !== null && positionError === null,
    persisted,
    battery,
  }), [profile, prep, where, regions, packUpdates, position, positionError, persisted, battery]);
  const score = readinessScore(checks);
  const close = () => useApp.getState().set({ prepOpen: false });
  const goTab = (tab: 'me' | 'packs') => useApp.getState().set({ prepOpen: false, tab });

  /** What tapping "Fix" does for each check. */
  const fix: Partial<Record<CheckId, () => void>> = {
    map: () => goTab('packs'),
    mapCurrent: () => goTab('packs'),
    location: () => retryLocation(),
    home: () => goTab('me'),
    contacts: () => goTab('me'),
    card: () => goTab('me'),
    routes: () => void runRoutes(),
    storage: () => void packStore.requestPersistence().then(setPersisted),
  };

  const runRoutes = async () => {
    setBusy('routes');
    const ok = await refreshRoutes().catch(() => false);
    setBusy(null);
    if (!ok) showToast(t('prep.routesNone'));
  };
  const toggle = async () => {
    if (prep.active) return update({ active: false, since: null });
    setBusy('on');
    await turnOn(t);
    setBusy(null);
  };
  const people = prep.people;
  const supplyDone = SUPPLIES.filter((s) => prep.supplies[s]).length;

  return (
    <div role="dialog" aria-modal="true" aria-label={t('prep.title')} className="safe-top safe-bottom fixed inset-0 z-50 overflow-y-auto bg-bg px-4" data-testid="prep-screen">
      <div className="mx-auto flex max-w-[480px] flex-col gap-4 pb-8">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-[22px] font-bold text-text">{t('prep.title')}</h2>
          <button type="button" onClick={close} aria-label={t('sos.close')} className="grid h-11 w-11 place-items-center rounded-[12px] border border-border text-text">
            <X size={22} strokeWidth={2.2} />
          </button>
        </div>

        {/* The switch. */}
        <section className={`rounded-card border p-4 ${prep.active ? 'border-accent-soft-border bg-accent-soft' : 'border-border bg-surface'}`}>
          <div className="flex items-start gap-3">
            <ShieldCheck size={28} strokeWidth={2.2} className={prep.active ? 'text-accent-text' : 'text-text-muted'} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-bold text-text">{prep.active ? t('prep.on') : t('prep.off')}</p>
              <p className="mt-1 text-[13px] text-text-2">
                {prep.active && prep.since
                  ? t('prep.onSince', { time: new Date(prep.since).toLocaleString(i18n.language, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) })
                  : t('prep.intro')}
              </p>
            </div>
          </div>
          <button type="button" onClick={() => void toggle()} disabled={busy === 'on'} data-testid="prep-toggle"
            className={`mt-3 h-12 w-full rounded-[12px] text-[15px] font-bold disabled:opacity-60 ${prep.active ? 'border border-border bg-bg text-text' : 'bg-accent text-on-accent'}`}>
            {busy === 'on' ? t('prep.preparing') : prep.active ? t('prep.turnOff') : t('prep.turnOn')}
          </button>
        </section>

        {/* Readiness. */}
        <section className="flex flex-col gap-2" aria-labelledby="prep-ready">
          <div className="flex items-baseline justify-between">
            <h3 id="prep-ready" className="label-caps">{t('prep.readiness')}</h3>
            <span className="text-[13px] font-semibold text-text-2" data-testid="prep-score">{t('prep.score', { done: score.done, total: score.total })}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-chip bg-surface-2" aria-hidden>
            <div className="h-full bg-accent transition-[width]" style={{ width: `${score.total ? (score.done / score.total) * 100 : 0}%` }} />
          </div>
          <ul className="flex flex-col gap-2">
            {checks.map((c) => (
              <li key={c.id} className="flex items-center gap-3 rounded-card border border-border bg-surface p-3" data-testid={`prep-check-${c.id}`}>
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${c.ok ? 'bg-success-soft text-success' : 'bg-surface-2 text-text-muted'}`} aria-hidden>
                  {c.ok ? <Check size={16} strokeWidth={3} /> : <Circle size={12} strokeWidth={2.5} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-text">{t(`prep.check.${c.id}`)}</p>
                  {!c.ok && <p className="text-[12px] text-text-muted">{t(c.unknown ? `prep.tip.${c.id}Unknown` : `prep.tip.${c.id}`, {
                    percent: battery ? Math.round(battery.level * 100) : 0 })}</p>}
                </div>
                {!c.ok && !c.unknown && fix[c.id] && (
                  <button type="button" onClick={fix[c.id]} disabled={c.id === 'routes' && busy === 'routes'}
                    className="h-10 shrink-0 rounded-[10px] border border-border px-3 text-[13px] font-semibold text-accent-text disabled:opacity-50">
                    {c.id === 'routes' && busy === 'routes' ? '…' : t('prep.fix')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        {/* Ready routes. */}
        <section className="flex flex-col gap-2" aria-labelledby="prep-routes">
          <div className="flex items-center justify-between">
            <h3 id="prep-routes" className="label-caps">{t('prep.readyRoutes')}</h3>
            <button type="button" onClick={() => void runRoutes()} disabled={busy === 'routes'} aria-label={t('prep.refreshRoutes')}
              className="flex h-10 items-center gap-1.5 rounded-[10px] px-2 text-[13px] font-semibold text-accent-text disabled:opacity-50">
              <RefreshCw size={16} strokeWidth={2.4} className={busy === 'routes' ? 'animate-spin' : ''} aria-hidden /> {t('prep.refreshRoutes')}
            </button>
          </div>
          {prep.readyRoutes.length === 0 && <p className="text-[13px] text-text-muted">{t('prep.routesEmpty')}</p>}
          {prep.readyRoutes.map((r) => (
            <button key={r.kind} type="button" data-testid={`prep-route-${r.kind}`}
              onClick={() => void openReadyRoute(r, t)}
              className="flex items-center gap-3 rounded-card border border-border bg-surface p-3 text-left">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-info-soft text-info" aria-hidden><Route size={20} strokeWidth={2.2} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-semibold uppercase tracking-wide text-text-muted">{t(`prep.kind.${r.kind}`)}</span>
                <span className="block truncate text-[15px] font-semibold text-text">{r.name}</span>
                <span className="block text-[12px] text-text-2">
                  {r.kind === 'home' && locked ? t('home.lockedRoute') : r.distance !== null && r.duration !== null
                    ? `${formatDistance(r.distance, t, i18n.language)} · ${formatDuration(r.duration, t)}`
                    : t('prep.noRoute')}
                </span>
              </span>
              <span className="text-[13px] font-bold text-accent-text">{t('prep.go')}</span>
            </button>
          ))}
          {prep.routesAt && <p className="text-[12px] text-text-muted">{t('prep.routesAt', { time: new Date(prep.routesAt).toLocaleString(i18n.language, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) })}</p>}
        </section>

        {/* Battery saver. */}
        <section className="flex items-center gap-3 rounded-card border border-border bg-surface p-3">
          <BatteryMedium size={22} strokeWidth={2.2} className="shrink-0 text-warning" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-text">{t('prep.batterySaver')}</p>
            <p className="text-[12px] text-text-muted">{t('prep.batterySaverHint')}</p>
          </div>
          <button type="button" role="switch" aria-checked={prep.batterySaver} aria-label={t('prep.batterySaver')}
            onClick={() => update({ batterySaver: !prep.batterySaver })}
            className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${prep.batterySaver ? 'bg-accent' : 'bg-surface-2'}`}>
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-[left] ${prep.batterySaver ? 'left-7' : 'left-1'}`} />
          </button>
        </section>

        {/* Supplies. */}
        <section className="flex flex-col gap-2" aria-labelledby="prep-supplies">
          <div className="flex items-baseline justify-between">
            <h3 id="prep-supplies" className="label-caps">{t('prep.supplies')}</h3>
            <span className="text-[13px] font-semibold text-text-2">{t('prep.score', { done: supplyDone, total: SUPPLIES.length })}</span>
          </div>
          <div className="flex items-center gap-3 rounded-card border border-border bg-surface p-3">
            <span className="flex-1 text-[14px] text-text">{t('prep.people')}</span>
            <button type="button" aria-label={t('prep.fewer')} onClick={() => update({ people: Math.max(1, people - 1) })}
              className="grid h-10 w-10 place-items-center rounded-[10px] border border-border text-text"><Minus size={18} /></button>
            <span className="w-6 text-center text-[16px] font-bold text-text" aria-live="polite">{people}</span>
            <button type="button" aria-label={t('prep.more')} onClick={() => update({ people: Math.min(20, people + 1) })}
              className="grid h-10 w-10 place-items-center rounded-[10px] border border-border text-text"><Plus size={18} /></button>
          </div>
          <ul className="flex flex-col gap-2">
            {SUPPLIES.map((s) => (
              <li key={s}>
                <label className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-card border border-border bg-surface p-3">
                  <input type="checkbox" checked={!!prep.supplies[s]} className="h-5 w-5 shrink-0 accent-[var(--color-accent)]"
                    onChange={(e) => update({ supplies: { ...prep.supplies, [s]: e.target.checked } })} />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[14px] font-semibold ${prep.supplies[s] ? 'text-text-muted line-through' : 'text-text'}`}>{t(`prep.supply.${s}`)}</span>
                    <span className="block text-[12px] text-text-muted">{t(`prep.supplyHint.${s}`, { gallons: waterGallons(people), people })}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <p className="text-[12px] text-text-muted">{t('prep.suppliesSource')}</p>
        </section>
      </div>
    </div>
  );
}
