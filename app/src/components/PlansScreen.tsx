/**
 * Plans: buy maps (Stripe checkout), see your plan and restore code, or unlock this phone with
 * a restore code. Opens when a download needs a plan, from the maps tab, and after checkout.
 */
import { Check, Copy, KeyRound, Lock, Mail, MapPin, ShieldCheck, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { showToast } from '../lib/backNav';
import {
  BillingError, canDownload, emailMyCode, pendingState, type PlanDevice, restore, setPendingState, startCheckout, type TierId, TIERS, tierOf,
} from '../lib/billing';
import { CATALOG } from '../pack/config';
import { useApp } from '../store/appStore';
import { SupportLink } from './SupportScreen';

const close = () => useApp.getState().set({ plansOpen: false, plansThanks: false, plansFor: null, plansTier: null });

function errorText(err: unknown, t: TFunction): string {
  const code = err instanceof Error ? err.message : '';
  if (!navigator.onLine) return t('plans.err.offline');
  if (['unknown-code', 'bad-code', 'revoked', 'bad-email', 'rate-limited'].includes(code)) return t(`plans.err.${code}`);
  if (code === 'swap-limit' && err instanceof BillingError && err.data.retryAt) {
    return t('plans.err.swap-limit', { date: new Date(err.data.retryAt).toLocaleDateString() });
  }
  return t('plans.err.generic');
}

function PlanCard({ id, current, picked, news }: { id: TierId; current: TierId | null; picked: boolean; news: boolean }) {
  const { t } = useTranslation();
  const tier = TIERS.find((x) => x.id === id)!;
  const forState = useApp((s) => s.plansFor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const popular = id === 2;
  const owned = current !== null && id <= current;
  const buy = async () => {
    setError(null);
    setBusy(true);
    try {
      await startCheckout(id, news); // leaves the app for Stripe's page
    } catch (err) {
      setError(errorText(err, t));
      setBusy(false);
    }
  };
  return (
    <article data-testid={`plan-${id}`}
      ref={(el) => { if (picked) el?.scrollIntoView({ block: 'center' }); }}
      className={`relative flex flex-col gap-3 rounded-card border p-[16px] ${popular ? 'border-accent bg-accent-soft' : 'border-border bg-surface'} ${picked ? 'ring-2 ring-accent' : ''}`}>
      {popular && (
        <span className="absolute -top-3 right-4 rounded-chip bg-accent px-3 py-1 text-[12px] font-bold text-on-accent">{t('plans.popular')}</span>
      )}
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[18px] font-bold text-text">{t(`plans.tier${id}.name`)}</h3>
        <p className="text-[22px] font-bold text-text">{tier.price}</p>
      </div>
      <p className="-mt-2 text-[13px] text-text-2">{t(`plans.tier${id}.tagline`)}</p>
      <ul className="flex flex-col gap-1.5">
        {[id === 1 && forState && !forState.full ? t('plans.tier1.mapsFor', { state: forState.name }) : t(`plans.tier${id}.maps`), t('plans.devices', { count: tier.devices }), t('plans.contacts', { count: tier.contacts }), t('plans.feat.offline'), t('plans.feat.trail'), t('plans.feat.prep'),
          ...(id === 3 ? [t('plans.feat.everywhere')] : [])].map((f) => (
          <li key={f} className="flex items-start gap-2 text-[14px] text-text">
            <Check size={18} strokeWidth={2.6} className="mt-0.5 shrink-0 text-success" aria-hidden />{f}
          </li>
        ))}
      </ul>
      {owned ? (
        <p className="flex h-12 items-center justify-center gap-2 rounded-[12px] border border-success-soft-border bg-success-soft text-[15px] font-semibold text-success-soft-text">
          <ShieldCheck size={18} aria-hidden /> {id === current ? t('plans.yourPlan') : t('plans.included')}
        </p>
      ) : (
        <button type="button" onClick={() => void buy()} disabled={busy} data-testid={`buy-${id}`}
          className={`h-12 rounded-[12px] text-[16px] font-bold disabled:opacity-50 ${popular ? 'bg-accent text-on-accent' : 'border border-accent text-accent-text'}`}>
          {busy ? t('plans.opening') : t('plans.buy', { price: tier.price })}
        </button>
      )}
      {error && <p role="alert" className="text-[13px] text-danger-soft-text">{error}</p>}
    </article>
  );
}

function RestoreForm() {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** All of the plan's phones are used: pick one to replace (a lost, sold or reset phone). */
  const [full, setFull] = useState<{ devices: PlanDevice[]; limit: number } | null>(null);
  const submit = async (replace?: string) => {
    setBusy(true);
    setError(null);
    try {
      const lic = await restore(code, replace);
      useApp.getState().set({ license: lic });
      showToast(t('plans.restored', { plan: t(`plans.tier${lic.tier}.name`) }));
      // Picked a state before restoring: download it now if the plan covers it.
      const pending = pendingState();
      setPendingState(null);
      useApp.getState().set({ plansOpen: false, plansThanks: false, plansFor: null, plansTier: null,
        autoInstall: pending && canDownload(pending) === 'ok' ? pending : null });
    } catch (err) {
      if (err instanceof BillingError && err.message === 'devices-full' && err.data.devices) {
        setFull({ devices: err.data.devices, limit: err.data.limit ?? err.data.devices.length });
      } else {
        setError(errorText(err, t));
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="rounded-card border border-border bg-surface p-[14px]" data-testid="restore">
      <summary className="flex cursor-pointer items-start gap-2 text-[15px] font-semibold text-text">
        <KeyRound size={18} aria-hidden className="mt-[2px] shrink-0 text-accent-text" />
        <span>
          {t('plans.haveCode')}
          {/* Visible even while closed: where the code is. */}
          <span className="mt-[2px] block text-[12px] font-normal text-text-muted">{t('plans.receiptReminder')}</span>
        </span>
      </summary>
      <p className="mt-2 text-[13px] text-text-2">{t('plans.codeHint')}</p>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); setFull(null); void submit(); }}>
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX-XXXX" autoComplete="off"
          autoCapitalize="characters" spellCheck={false} aria-label={t('plans.codeLabel')} maxLength={14}
          className="h-12 min-w-0 flex-1 rounded-[12px] border border-border bg-bg px-3 font-mono text-[16px] tracking-wider text-text" />
        <button type="submit" disabled={busy || code.trim().length < 14}
          className="h-12 rounded-[12px] bg-accent px-4 text-[15px] font-bold text-on-accent disabled:opacity-40">{t('plans.restore')}</button>
      </form>
      {full && (
        <div className="mt-3 flex flex-col gap-2" data-testid="devices-full">
          <p className="text-[14px] font-semibold text-text">{t('plans.full.title', { count: full.limit })}</p>
          <p className="text-[13px] text-text-2">{t('plans.full.hint')}</p>
          {full.devices.map((d) => (
            <button key={d.id} type="button" disabled={busy} onClick={() => void submit(d.id)}
              className="flex min-h-12 items-center gap-3 rounded-[12px] border border-border bg-bg px-3 text-left disabled:opacity-50">
              <Smartphone size={18} aria-hidden className="shrink-0 text-text-muted" />
              <span className="flex-1">
                <span className="block text-[14px] font-semibold text-text">{d.label || t('plans.full.unnamed')}</span>
                <span className="block text-[12px] text-text-muted">{t('plans.full.seen', { date: new Date(d.seen).toLocaleDateString() })}</span>
              </span>
              <span className="text-[13px] font-semibold text-accent-text">{t('plans.full.replace')}</span>
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-[13px] text-danger-soft-text">{error}</p>}
      {error && <SupportLink issue="restore" />}
      <LostCode />
    </details>
  );
}

/** "Lost your code?": Stripe emails the receipt (with the code) again to the checkout address. */
function LostCode() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setState('busy');
    setError(null);
    try {
      await emailMyCode(email);
      setState('sent');
    } catch (err) {
      setError(errorText(err, t));
      setState('idle');
    }
  };
  return (
    <details className="mt-3 border-t border-border pt-3" data-testid="lost-code">
      <summary className="flex cursor-pointer items-center gap-2 text-[14px] font-semibold text-accent-text">
        <Mail size={16} aria-hidden /> {t('plans.lost.title')}
      </summary>
      {state === 'sent' ? (
        <p role="status" className="mt-2 text-[13px] text-text-2">{t('plans.lost.sent', { email })}</p>
      ) : (
        <>
          <p className="mt-2 text-[13px] text-text-2">{t('plans.lost.hint')}</p>
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email"
              aria-label={t('plans.lost.label')} placeholder={t('plans.lost.label')}
              className="h-12 min-w-0 flex-1 rounded-[12px] border border-border bg-bg px-3 text-[16px] text-text" />
            <button type="submit" disabled={state === 'busy' || !email.includes('@')}
              className="h-12 rounded-[12px] border border-accent px-4 text-[15px] font-bold text-accent-text disabled:opacity-40">{t('plans.lost.send')}</button>
          </form>
        </>
      )}
      {error && <p role="alert" className="mt-2 text-[13px] text-danger-soft-text">{error}</p>}
    </details>
  );
}

/** Shown right after checkout: the restore code, to keep. */
function Thanks() {
  const { t } = useTranslation();
  const lic = useApp((s) => s.license);
  if (!lic) return null;
  // The state picked before checkout: one tap downloads it.
  const pending = pendingState();
  const pendingEntry = pending && canDownload(pending) === 'ok' ? CATALOG.find((c) => c.id === pending) : undefined;
  const go = () => {
    setPendingState(null);
    useApp.getState().set({ plansOpen: false, plansThanks: false, plansFor: null, plansTier: null, tab: 'packs', autoInstall: pendingEntry?.id ?? null });
  };
  const copy = () => void navigator.clipboard?.writeText(lic.code).then(() => showToast(t('plans.copied')), () => undefined);
  return (
    <section className="flex flex-col gap-3 rounded-card border border-success-soft-border bg-success-soft p-[16px]" data-testid="plans-thanks">
      <h3 className="text-[18px] font-bold text-text">{t('plans.thanks', { plan: t(`plans.tier${lic.tier}.name`) })}</h3>
      <p className="text-[14px] text-text-2">{t('plans.keepCode')}</p>
      <button type="button" onClick={copy} className="flex h-14 items-center justify-center gap-3 rounded-[12px] border border-border bg-bg font-mono text-[20px] font-bold tracking-widest text-text">
        {lic.code} <Copy size={18} aria-hidden className="text-text-muted" />
      </button>
      <button type="button" onClick={go} data-testid="thanks-continue"
        className="h-12 rounded-[12px] bg-accent text-[16px] font-bold text-on-accent">
        {pendingEntry ? t('plans.downloadNow', { state: pendingEntry.name }) : t('plans.chooseMaps')}
      </button>
    </section>
  );
}

export function PlansScreen() {
  const { t } = useTranslation();
  const lic = useApp((s) => s.license);
  const thanks = useApp((s) => s.plansThanks);
  const forState = useApp((s) => s.plansFor);
  const picked = useApp((s) => s.plansTier);
  const [news, setNews] = useState(false); // opt-in only: never ticked for people
  const current = tierOf(lic)?.id ?? null;
  return (
    <div role="dialog" aria-modal="true" aria-label={t('plans.title')} data-testid="plans-screen"
      className="safe-top safe-bottom fixed inset-0 z-50 overflow-y-auto bg-bg px-4">
      <div className="mx-auto flex max-w-[520px] flex-col gap-4 pb-8 pt-3">
        <header className="flex items-center justify-between">
          <h2 className="text-[22px] font-bold text-text">{thanks ? t('plans.allSet') : t('plans.title')}</h2>
          <button type="button" onClick={close} aria-label={t('plans.close')}
            className="grid h-11 w-11 place-items-center rounded-[12px] border border-border bg-surface text-text"><X size={20} aria-hidden /></button>
        </header>
        {thanks ? <Thanks /> : (
          <>
            {forState && (
              <p className="flex items-start gap-2 rounded-card border border-accent-soft-border bg-accent-soft p-[14px] text-[14px] text-text" data-testid="plans-for">
                <MapPin size={18} aria-hidden className="mt-0.5 shrink-0 text-accent-text" />
                {forState.full ? t('plans.forFull', { state: forState.name }) : t('plans.forState', { state: forState.name })}
              </p>
            )}
            <p className="text-[14px] text-text-2">{t('plans.intro')}</p>
            <div className="mt-2 flex flex-col gap-5">
              {TIERS.map((x) => <PlanCard key={x.id} id={x.id} current={current} picked={picked === x.id} news={news} />)}
            </div>
            <label className="flex items-start gap-3 rounded-card border border-border bg-surface p-[14px]" data-testid="news-optin">
              <input type="checkbox" checked={news} onChange={(e) => setNews(e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0 accent-[#FF7A1A]" />
              <span className="text-[14px] text-text">
                {t('plans.news')}
                <span className="mt-1 block text-[12px] text-text-muted">{t('plans.emailUse')}</span>
              </span>
            </label>
            <p className="flex items-start gap-2 text-[13px] text-text-muted">
              <Lock size={16} className="mt-0.5 shrink-0" aria-hidden /> {t('plans.trust')}
            </p>
            <section className="rounded-card border border-border bg-surface p-[14px]">
              <h3 className="label-caps">{t('plans.freeTitle')}</h3>
              <p className="mt-1 text-[13px] text-text-2">{t('plans.free')}</p>
            </section>
            <RestoreForm />
          </>
        )}
      </div>
    </div>
  );
}

/** "Your plan" card on the maps tab (only when paid maps are on). */
export function PlanSummary() {
  const { t } = useTranslation();
  const lic = useApp((s) => s.license);
  const tier = tierOf(lic);
  const open = () => useApp.getState().set({ plansOpen: true });
  if (!lic || !tier) {
    return (
      <button type="button" onClick={open} data-testid="open-plans"
        className="flex h-12 items-center justify-center rounded-[12px] bg-accent text-[15px] font-bold text-on-accent">{t('plans.choose')}</button>
    );
  }
  const used = tier.maps === 'all' ? t('plans.allStates') : t('plans.used', { used: lic.states.length, total: tier.maps });
  return (
    <section className="flex flex-col gap-2 rounded-card border border-border bg-surface p-[14px]" data-testid="plan-summary">
      <div className="flex items-center justify-between">
        <h3 className="label-caps">{t('plans.yourPlan')}</h3>
        <span className="text-[15px] font-semibold text-text">{t(`plans.tier${lic.tier}.name`)}</span>
      </div>
      <p className="text-[13px] text-text-2">{used}</p>
      <p className="text-[13px] text-text-2">{t('plans.codeIs')} <span className="font-mono font-bold tracking-wider text-text">{lic.code}</span></p>
      {tier.id < 3 && (
        <button type="button" onClick={open} className="h-11 rounded-[10px] border border-border bg-bg text-[13px] font-semibold text-accent-text">{t('plans.upgrade')}</button>
      )}
    </section>
  );
}
