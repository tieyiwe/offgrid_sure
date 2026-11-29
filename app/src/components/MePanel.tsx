/**
 * Me: emergency card (shown on the SOS screen), up to 3 SOS contacts, and home for
 * "Get me home". Everything is saved on this device only.
 */
import { Home, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { type Profile, saveProfile } from '../lib/profile';
import { useApp } from '../store/appStore';
import { PanelHeader } from './PanelHeader';

function update(patch: Partial<Profile>): void {
  const next = { ...useApp.getState().profile, ...patch };
  saveProfile(next);
  useApp.getState().set({ profile: next });
}

const input = 'h-12 w-full rounded-[12px] border border-border bg-bg px-3 text-[15px] text-text placeholder:text-text-muted';

export function MePanel() {
  const { t } = useTranslation();
  const p = useApp((s) => s.profile);
  const position = useApp((s) => s.position);
  const mapCenter = useApp((s) => s.mapCenter);
  const field = (key: 'name' | 'bloodType' | 'allergies' | 'medications' | 'conditions' | 'meetingPoint') => (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] font-semibold text-text-muted">{t(`me.${key}`)}</span>
      <input className={input} value={p[key]} onChange={(e) => update({ [key]: e.target.value })} autoComplete="off" />
    </label>
  );
  const setHome = (point: [number, number] | null) => point && update({ home: { label: t('me.home'), point } });

  return (
    <section className="flex flex-col gap-3" aria-label={t('nav.me')} data-testid="me-panel">
      <PanelHeader title={t('me.title')} />

      <button type="button" onClick={() => useApp.getState().set({ sosOpen: true })}
        className="flex h-14 items-center justify-center gap-2 rounded-[14px] bg-danger text-[16px] font-bold text-white">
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

      <h3 className="label-caps mt-1">{t('me.card')}</h3>
      <div className="flex flex-col gap-2 rounded-card border border-accent-soft-border bg-accent-soft p-[14px]">
        {field('name')}
        {field('bloodType')}
        {field('allergies')}
        {field('medications')}
        {field('conditions')}
        {field('meetingPoint')}
      </div>
      <p className="text-[12px] text-text-muted">{t('me.privacy')}</p>
    </section>
  );
}
