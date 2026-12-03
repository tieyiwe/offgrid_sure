/**
 * SOS screen: hold 3 s to text your location to your SOS contacts (opens the phone's
 * messaging app; SMS works without mobile data), call 911, the emergency card, and tools:
 * flashlight, loud alarm, first aid. Works even if the rest of the app has no pack.
 */
import { Flashlight, HeartPulse, Phone, Siren, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CARD_FIELDS, sosContacts } from '../lib/profile';
import { sosLink, sosMessage } from '../lib/sos';
import { setAlarm, setTorch } from '../lib/tools';
import { useApp } from '../store/appStore';

const HOLD_MS = 3000;
const R = 86; // progress ring radius inside the 190 px button

function HoldButton({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const [progress, setProgress] = useState(0);
  const raf = useRef<number | null>(null);
  const started = useRef(0);

  const stop = () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    setProgress(0);
  };
  const tick = () => {
    const p = Math.min(1, (performance.now() - started.current) / HOLD_MS);
    setProgress(p);
    if (p >= 1) {
      raf.current = null;
      navigator.vibrate?.([200, 100, 200]);
      onDone();
      setTimeout(() => setProgress(0), 600);
      return;
    }
    raf.current = requestAnimationFrame(tick);
  };
  const begin = () => {
    // Already holding (a second finger, or key auto-repeat): starting another animation loop
    // would orphan the first one, which stop() can then no longer cancel, so SOS would still
    // send after the user let go.
    if (raf.current !== null) return;
    navigator.vibrate?.(30);
    started.current = performance.now();
    raf.current = requestAnimationFrame(tick);
  };
  useEffect(() => stop, []);

  const c = 2 * Math.PI * R;
  return (
    <button type="button" aria-label={t('sos.holdLabel')} data-testid="sos-hold"
      onPointerDown={begin} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      // Keyboard / switch access: hold Space or Enter for 3 s (a click alone never sends SOS).
      onKeyDown={(e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        if (!e.repeat) begin();
      }}
      onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && stop()}
      onBlur={stop}
      onContextMenu={(e) => e.preventDefault()}
      className="relative grid h-[190px] w-[190px] touch-none select-none place-items-center rounded-full bg-danger ring-[10px] ring-[#8A2A2E]">
      <svg className="absolute inset-0 -rotate-90" viewBox="0 0 190 190" aria-hidden>
        <circle cx="95" cy="95" r={R} fill="none" stroke="rgba(255,255,255,0.95)" strokeWidth="8"
          strokeDasharray={c} strokeDashoffset={c * (1 - progress)} strokeLinecap="round" />
      </svg>
      <span className="flex flex-col items-center text-white">
        <span className="font-display text-[40px] font-extrabold leading-none">SOS</span>
        <span className="mt-1 text-[13px] font-semibold">{t('sos.hold')}</span>
      </span>
    </button>
  );
}

export function SosScreen() {
  const { t } = useTranslation();
  const profile = useApp((s) => s.profile);
  const locked = useApp((s) => !!s.profile.lock && !s.unlocked);
  const position = useApp((s) => s.position);
  const [status, setStatus] = useState<'idle' | 'opened' | 'noContacts'>('idle');
  const [torch, setTorchOn] = useState<'off' | 'on' | 'screen'>('off');
  const [alarm, setAlarmOn] = useState(false);
  const [aid, setAid] = useState<number | null>(null);
  const contacts = sosContacts(profile);
  const firstAid = t('firstAid.items', { returnObjects: true }) as { title: string; steps: string[] }[];

  useEffect(() => () => {
    void setTorch(false);
    setAlarm(false);
  }, []);

  const send = () => {
    const link = sosLink(profile, sosMessage(profile, position, t, locked, useApp.getState().positionAt));
    if (!link) return setStatus('noContacts');
    setStatus('opened');
    window.location.href = link;
  };
  const toggleTorch = async () => {
    if (torch !== 'off') {
      await setTorch(false);
      return setTorchOn('off');
    }
    setTorchOn((await setTorch(true)) ? 'on' : 'screen'); // no LED control -> bright white screen
  };
  const close = () => useApp.getState().set({ sosOpen: false });
  // Locked: only the fields the user made public (readable by responders without unlocking).
  const card: [string, string][] = CARD_FIELDS
    .filter((f) => !locked || profile.publicFields.includes(f))
    .map((f) => [t(`me.${f}`), profile[f]] as [string, string])
    .filter(([, v]) => v);

  if (torch === 'screen') {
    return (
      <button type="button" onClick={() => setTorchOn('off')} className="fixed inset-0 z-[60] bg-white text-[15px] font-semibold text-black">
        {t('sos.screenLightOff')}
      </button>
    );
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={t('a11y.sos')} className="safe-top safe-bottom fixed inset-0 z-50 overflow-y-auto bg-bg px-4" data-testid="sos-screen">
      <div className="mx-auto flex max-w-[480px] flex-col gap-4 pb-6">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-[22px] font-bold text-text">{t('sos.title')}</h2>
          <button type="button" onClick={close} aria-label={t('sos.close')} className="grid h-11 w-11 place-items-center rounded-[12px] border border-border text-text">
            <X size={22} strokeWidth={2.2} />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3 py-2">
          <HoldButton onDone={send} />
          <p className="text-center text-[13px] text-text-2">
            {contacts.length
              ? locked ? t('sos.willTextCount', { count: contacts.length }) : t('sos.willText', { names: contacts.map((c) => c.name || c.phone).join(', ') })
              : t('sos.noContactsShort')}
          </p>
          {status === 'opened' && <p role="status" className="text-center text-[13px] font-semibold text-success-soft-text">{t('sos.opened')}</p>}
          {status === 'noContacts' && (
            <p role="alert" className="text-center text-[13px] text-danger-soft-text">
              {t('sos.noContacts')}{' '}
              <button type="button" className="underline" onClick={() => useApp.getState().set({ sosOpen: false, tab: 'me' })}>{t('sos.addContacts')}</button>
            </p>
          )}
          {!position && <p className="text-center text-[12px] text-text-muted">{t('sos.noFix')}</p>}
        </div>

        <a href="tel:911" className="flex h-[52px] items-center justify-center gap-2 rounded-[14px] border border-danger-soft-border bg-danger-soft text-[16px] font-bold text-danger-soft-text">
          <Phone size={20} strokeWidth={2.4} aria-hidden /> {t('sos.call911')}
        </a>

        <section className="rounded-card border border-accent-soft-border bg-accent-soft p-[14px]" aria-label={t('me.card')}>
          <h3 className="label-caps !text-accent-soft-text">{t('me.card')}</h3>
          {card.length ? (
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[15px]">
              {card.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-text-muted">{k}</dt>
                  <dd className="font-semibold text-text">{v}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-2 text-[13px] text-text-2">{t('sos.cardEmpty')}</p>
          )}
          {position && <p className="mt-2 text-[13px] text-accent-soft-text">{t('sos.myLocation', { lat: position[1].toFixed(5), lon: position[0].toFixed(5) })}</p>}
        </section>

        <h3 className="label-caps">{t('sos.tools')}</h3>
        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => void toggleTorch()} aria-pressed={torch === 'on'}
            className={`flex h-[78px] flex-col items-center justify-center gap-1 rounded-card border text-[13px] font-semibold ${torch === 'on' ? 'border-warning bg-accent-soft text-warning' : 'border-border bg-surface text-text-2'}`}>
            <Flashlight size={24} strokeWidth={2.2} aria-hidden /> {t('sos.flashlight')}
          </button>
          <button type="button" onClick={() => { setAlarm(!alarm); setAlarmOn(!alarm); }} aria-pressed={alarm}
            className={`flex h-[78px] flex-col items-center justify-center gap-1 rounded-card border text-[13px] font-semibold ${alarm ? 'border-danger bg-danger-soft text-danger-soft-text' : 'border-border bg-surface text-text-2'}`}>
            <Siren size={24} strokeWidth={2.2} aria-hidden /> {alarm ? t('sos.alarmStop') : t('sos.alarm')}
          </button>
          <button type="button" onClick={() => setAid(aid === null ? 0 : null)} aria-expanded={aid !== null}
            className="flex h-[78px] flex-col items-center justify-center gap-1 rounded-card border border-border bg-surface text-[13px] font-semibold text-text-2">
            <HeartPulse size={24} strokeWidth={2.2} aria-hidden /> {t('sos.firstAid')}
          </button>
        </div>

        {aid !== null && (
          <section aria-label={t('sos.firstAid')} className="flex flex-col gap-2">
            <p className="text-[12px] text-text-muted">{t('firstAid.disclaimer')}</p>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
              {firstAid.map((c, i) => (
                <button key={c.title} type="button" onClick={() => setAid(i)} aria-pressed={aid === i}
                  className={`h-11 shrink-0 rounded-chip border px-4 text-[13px] font-semibold ${aid === i ? 'border-accent-soft-border bg-accent-soft text-accent-soft-text' : 'border-border bg-surface text-text-2'}`}>
                  {c.title}
                </button>
              ))}
            </div>
            <ol className="flex list-decimal flex-col gap-2 rounded-card border border-border bg-surface p-[14px] pl-8 text-[15px] text-text">
              {firstAid[aid]?.steps.map((s) => <li key={s}>{s}</li>)}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}
