/**
 * Me: emergency card, SOS contacts, home, emergency QR, and the phone-lock privacy screen.
 * Public card fields stay readable for responders; everything else can require the phone's
 * fingerprint / Face ID / PIN. Everything is saved on this device only.
 */
import { PAYMENTS_ON, contactLimit } from '../lib/billing';
import { Fingerprint, Home, Lock, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createPhoneLock, phoneLockAvailable, verifyPhoneLock } from '../lib/cardLock';
import { CARD_FIELDS, type CardField, type Profile, publicCardLines, resetLockedProfile, saveProfile } from '../lib/profile';
import { useApp } from '../store/appStore';
import { EmergencyQr } from './EmergencyQr';
import { PanelHeader } from './PanelHeader';
import { SupportEntry } from './SupportScreen';
import { QuickStartEntry } from './QuickStartScreen';

function update(patch: Partial<Profile>): void {
  const next = { ...useApp.getState().profile, ...patch };
  saveProfile(next);
  useApp.getState().set({ profile: next });
}

/** Ask for fingerprint / Face ID / PIN; on success the private info opens for this session. */
export async function unlockPrivateInfo(): Promise<boolean> {
  const lock = useApp.getState().profile.lock;
  if (!lock) return true;
  const ok = await verifyPhoneLock(lock.credentialId);
  if (ok) useApp.getState().set({ unlocked: true });
  return ok;
}

const input = 'h-12 w-full rounded-[12px] border border-border bg-bg px-3 text-[16px] text-text placeholder:text-text-muted'; // 16px: iOS zooms into smaller inputs
const sosBtn = 'flex h-14 items-center justify-center gap-2 rounded-[14px] bg-danger text-[16px] font-bold text-white';

function LockedMe() {
  const { t } = useTranslation();
  const p = useApp((s) => s.profile);
  const [failed, setFailed] = useState(false);
  const lines = publicCardLines(p, (f) => t(`me.${f}`));
  const forgot = () => {
    if (!window.confirm(t('lock.resetConfirm'))) return;
    update(resetLockedProfile(p));
    useApp.getState().set({ unlocked: true });
  };
  return (
    <section className="flex flex-col gap-3" aria-label={t('nav.me')} data-testid="me-panel">
      <PanelHeader title={t('me.title')} />
      <button type="button" onClick={() => useApp.getState().set({ sosOpen: true })} className={sosBtn}>
        <ShieldAlert size={22} strokeWidth={2.4} aria-hidden /> {t('me.openSos')}
      </button>
      <div className="flex flex-col gap-2 rounded-card border border-accent-soft-border bg-accent-soft p-[14px]" data-testid="public-card">
        <h3 className="label-caps !text-accent-soft-text">{t('me.card')}</h3>
        {lines.length ? lines.map((l) => <p key={l} className="text-[15px] text-text">{l}</p>) : <p className="text-[13px] text-text-2">{t('sos.cardEmpty')}</p>}
      </div>
      <div className="flex flex-col gap-2 rounded-card border border-border bg-surface p-[14px]">
        <p className="inline-flex items-center gap-2 text-[15px] font-semibold text-text"><Lock size={18} aria-hidden /> {t('lock.lockedTitle')}</p>
        <p className="text-[13px] text-text-2">{t('lock.lockedBody')}</p>
        <button type="button" data-testid="unlock" onClick={() => void unlockPrivateInfo().then((ok) => setFailed(!ok))}
          className="flex h-12 items-center justify-center gap-2 rounded-[12px] bg-accent text-[15px] font-bold text-on-accent">
          <Fingerprint size={20} strokeWidth={2.2} aria-hidden /> {t('lock.unlock')}
        </button>
        {failed && <p role="alert" className="text-[13px] text-danger-soft-text">{t('lock.failed')}</p>}
        <button type="button" onClick={forgot} className="h-11 text-[13px] font-semibold text-text-muted underline">{t('lock.forgot')}</button>
      </div>
      <EmergencyQr locked />
    </section>
  );
}

function LockSettings() {
  const { t } = useTranslation();
  const p = useApp((s) => s.profile);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState(false);
  const [needPublic, setNeedPublic] = useState(false);
  useEffect(() => void phoneLockAvailable().then(setAvailable), []);
  // What responders still see while locked (the public card and its QR). Empty = nothing to show.
  const hasPublic = publicCardLines(p, (f) => f).length > 0;
  useEffect(() => { if (hasPublic) setNeedPublic(false); }, [hasPublic]);

  const enable = async () => {
    setError(false);
    // Locking with no public field filled in would leave responders an empty card and no QR.
    if (!hasPublic) return setNeedPublic(true);
    try {
      update({ lock: { credentialId: await createPhoneLock() } });
      useApp.getState().set({ unlocked: true });
    } catch {
      setError(true);
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-card border border-border bg-surface p-[14px]" data-testid="lock-settings">
      <p className="inline-flex items-center gap-2 text-[15px] font-semibold text-text"><Lock size={18} aria-hidden /> {t('lock.title')}</p>
      <p className="text-[13px] text-text-2">{t('lock.explain')}</p>
      {available === false && <p className="text-[13px] text-text-muted">{t('lock.unavailable')}</p>}
      {available && !p.lock && (
        <button type="button" data-testid="lock-enable" onClick={() => void enable()}
          className="flex h-12 items-center justify-center gap-2 rounded-[12px] bg-accent text-[15px] font-bold text-on-accent">
          <Fingerprint size={20} strokeWidth={2.2} aria-hidden /> {t('lock.enable')}
        </button>
      )}
      {p.lock && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" data-testid="lock-now" onClick={() => useApp.getState().set({ unlocked: false })}
            className="h-11 rounded-[10px] border border-border bg-bg text-[13px] font-semibold text-text-2">{t('lock.lockNow')}</button>
          <button type="button" onClick={() => update({ lock: null })}
            className="h-11 rounded-[10px] border border-border bg-bg text-[13px] font-semibold text-text-2">{t('lock.disable')}</button>
        </div>
      )}
      {needPublic && <p role="alert" data-testid="lock-need-public" className="text-[13px] text-danger-soft-text">{t('lock.needPublic')}</p>}
      {error && <p role="alert" className="text-[13px] text-danger-soft-text">{t('lock.enableFailed')}</p>}
    </div>
  );
}

export function MePanel() {
  const { t } = useTranslation();
  const p = useApp((s) => s.profile);
  const unlocked = useApp((s) => s.unlocked);
  const position = useApp((s) => s.position);
  const mapCenter = useApp((s) => s.mapCenter);
  if (p.lock && !unlocked) return <LockedMe />;

  const togglePublic = (f: CardField, on: boolean) =>
    update({ publicFields: on ? [...new Set([...p.publicFields, f])] : p.publicFields.filter((x) => x !== f) });
  const setHome = (point: [number, number] | null) => point && update({ home: { label: t('me.home'), point } });

  return (
    <section className="flex flex-col gap-3" aria-label={t('nav.me')} data-testid="me-panel">
      <PanelHeader title={t('me.title')} />

      <button type="button" onClick={() => useApp.getState().set({ sosOpen: true })} className={sosBtn}>
        <ShieldAlert size={22} strokeWidth={2.4} aria-hidden /> {t('me.openSos')}
      </button>

      <h3 className="label-caps mt-1">{t('me.home')}</h3>
      <div className="flex flex-col gap-2 rounded-card border border-border bg-surface p-[14px]">
        <p className="inline-flex items-center gap-2 text-[15px] text-text">
          <Home size={18} strokeWidth={2.2} aria-hidden className="text-accent-text" />
          {p.home ? `${p.home.point[1].toFixed(5)}, ${p.home.point[0].toFixed(5)}` : t('me.homeNotSet')}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={!position} onClick={() => setHome(position)}
            className="h-11 rounded-[10px] border border-border bg-bg text-[13px] font-semibold text-text-2 disabled:opacity-40">{t('me.useMyLocation')}</button>
          <button type="button" disabled={!mapCenter} onClick={() => setHome(mapCenter)}
            className="h-11 rounded-[10px] border border-border bg-bg text-[13px] font-semibold text-text-2 disabled:opacity-40">{t('me.useMapCenter')}</button>
        </div>
        <p className="text-[12px] text-text-muted">{t('me.homeHint')}</p>
      </div>

      <h3 className="label-caps mt-1">{t('me.contacts')}</h3>
      <p className="text-[12px] text-text-muted">{t('me.contactsHint')}</p>
      {p.contacts.map((c, i) => (
        <div key={i} className="grid grid-cols-2 gap-2">
          <input className={input} placeholder={t('me.contactName', { n: i + 1 })} value={c.name} autoComplete="off"
            onChange={(e) => update({ contacts: p.contacts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
          <input className={input} placeholder={t('me.contactPhone')} value={c.phone} type="tel" inputMode="tel" autoComplete="off"
            onChange={(e) => update({ contacts: p.contacts.map((x, j) => (j === i ? { ...x, phone: e.target.value } : x)) })} />
        </div>
      ))}
      {/* More contacts with higher plans (3 / 5 / 10). Contacts already saved are never removed. */}
      {p.contacts.length < contactLimit() && (
        <button type="button" data-testid="add-contact" onClick={() => update({ contacts: [...p.contacts, { name: '', phone: '' }] })}
          className="h-11 rounded-[10px] border border-dashed border-border text-[13px] font-semibold text-accent-text">
          {t('me.addContact', { left: contactLimit() - p.contacts.length })}
        </button>
      )}
      {PAYMENTS_ON && p.contacts.length >= contactLimit() && contactLimit() < 10 && (
        <p className="text-[12px] text-text-muted">{t('me.moreContacts')}</p>
      )}

      <h3 className="label-caps mt-1">{t('me.card')}</h3>
      <p className="text-[12px] text-text-muted">{t('me.publicHint')}</p>
      <div className="flex flex-col gap-3 rounded-card border border-accent-soft-border bg-accent-soft p-[14px]">
        {CARD_FIELDS.map((f) => (
          <div key={f} className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label htmlFor={`card-${f}`} className="text-[12px] font-semibold text-text-muted">{t(`me.${f}`)}</label>
              <label className="inline-flex items-center gap-2 text-[12px] text-accent-soft-text">
                {t('me.public')}
                <input type="checkbox" checked={p.publicFields.includes(f)} onChange={(e) => togglePublic(f, e.target.checked)}
                  aria-label={t('me.publicField', { field: t(`me.${f}`) })} className="h-5 w-5 accent-[#FF7A1A]" />
              </label>
            </div>
            <input id={`card-${f}`} className={input} value={p[f]} onChange={(e) => update({ [f]: e.target.value })} autoComplete="off" />
          </div>
        ))}
      </div>

      <EmergencyQr />
      <LockSettings />
      <QuickStartEntry />
      <SupportEntry />
      <p className="text-[12px] text-text-muted">{t('me.privacy')}</p>
    </section>
  );
}
