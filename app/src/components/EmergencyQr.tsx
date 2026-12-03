/**
 * Offline emergency QR: plain text (public card fields + optional emergency contact). Any
 * phone camera shows the text with no internet and no app. Can be saved as a lock-screen
 * image so responders can read it without unlocking the phone.
 */
import { Download } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type CardField, emergencyQrText, publicCardLines, saveProfile } from '../lib/profile';
import { useApp } from '../store/appStore';

/** Tall image for the phone lock screen: key facts in large type + the QR. */
async function lockScreenImage(title: string, lines: string[], qrText: string, footer: string): Promise<string> {
  const W = 1080, H = 2340;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0F1419';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#E5484D';
  g.font = '800 72px Inter, sans-serif';
  g.fillText(title, 80, 560); // below the clock area
  g.fillStyle = '#E8EDF2';
  g.font = '600 46px Inter, sans-serif';
  let y = 660;
  for (const l of lines.slice(0, 8)) {
    g.fillText(l.length > 40 ? `${l.slice(0, 39)}…` : l, 80, y);
    y += 70;
  }
  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, qrText, { width: 620, margin: 2, errorCorrectionLevel: 'M' });
  g.fillStyle = '#FFFFFF';
  g.fillRect((W - 660) / 2, y + 30, 660, 660);
  g.drawImage(qr, (W - 620) / 2, y + 50);
  g.fillStyle = '#9AA6B2';
  g.font = '500 36px Inter, sans-serif';
  g.fillText(footer, 80, y + 760);
  return c.toDataURL('image/png');
}

/** `locked`: private info is locked, so the QR leaves out the SOS contact (contacts are private) and its switch is hidden. */
export function EmergencyQr({ locked = false }: { locked?: boolean }) {
  const { t } = useTranslation();
  const stored = useApp((s) => s.profile);
  const p = locked ? { ...stored, qrIncludesContact: false } : stored;
  const [src, setSrc] = useState<string | null>(null);
  const label = (f: CardField) => t(`me.${f}`);
  const lines = publicCardLines(p, label);
  const text = emergencyQrText(p, label, t('qr.title'), t('qr.contact'));

  useEffect(() => {
    if (!lines.length) return setSrc(null);
    // `live`: an older render's QR must not land after a newer one (or after the card was
    // emptied). A card too long for a QR code rejects: show no QR rather than an outdated one.
    let live = true;
    QRCode.toDataURL(text, { width: 480, margin: 2, errorCorrectionLevel: 'M' })
      .then((url) => live && setSrc(url), () => live && setSrc(null));
    return () => {
      live = false;
    };
  }, [text, lines.length]);

  const save = async () => {
    const url = await lockScreenImage(t('qr.title'), text.split('\n').slice(1), text, t('qr.footer')).catch(() => null);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = 'offgridsure-emergency.png';
    a.click();
  };

  return (
    <section className="flex flex-col gap-2 rounded-card border border-border bg-surface p-[14px]" data-testid="emergency-qr">
      <h3 className="label-caps">{t('qr.heading')}</h3>
      {src ? (
        <>
          <img src={src} alt={t('qr.alt')} className="mx-auto w-[220px] rounded-[12px] bg-white" />
          <p className="text-[12px] text-text-muted">{t('qr.explain')}</p>
          {!locked && <label className="flex min-h-[44px] items-center justify-between gap-3 text-[13px] text-text-2">
            {t('qr.includeContact')}
            <input type="checkbox" checked={p.qrIncludesContact} className="h-6 w-6 accent-[#FF7A1A]"
              onChange={(e) => { const next = { ...stored, qrIncludesContact: e.target.checked }; saveProfile(next); useApp.getState().set({ profile: next }); }} />
          </label>}
          <button type="button" onClick={() => void save()}
            className="flex h-12 items-center justify-center gap-2 rounded-[12px] border border-border bg-bg text-[13px] font-semibold text-text-2">
            <Download size={18} strokeWidth={2.2} aria-hidden /> {t('qr.save')}
          </button>
          <p className="text-[12px] text-text-muted">{t('qr.wallpaperTip')}</p>
        </>
      ) : (
        <p className="text-[13px] text-text-muted">{t('qr.empty')}</p>
      )}
    </section>
  );
}
