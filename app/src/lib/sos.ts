/** Builds the SOS text message and the sms: link that opens the phone's messaging app. */
import type { TFunction } from 'i18next';
import type { LonLat } from '../routing/geo';
import { type Profile, sosContacts } from './profile';

/** `publicOnly`: when private info is locked, the text carries only public card fields. */
/** A fix older than this is sent as "last known location (at HH:MM)", never as current. */
export const STALE_FIX_MS = 2 * 60_000;

export function sosMessage(p: Profile, position: LonLat | null, t: TFunction, publicOnly = false, positionAt: number | null = null, now = Date.now()): string {
  const parts = [t('sos.message')];
  if (position) {
    const [lon, lat] = position;
    const stale = positionAt !== null && now - positionAt > STALE_FIX_MS;
    const time = stale ? new Date(positionAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    parts.push(stale
      ? t('sos.messageLocationOld', { lat: lat.toFixed(5), lon: lon.toFixed(5), time })
      : t('sos.messageLocation', { lat: lat.toFixed(5), lon: lon.toFixed(5) }));
    parts.push(`https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=17/${lat.toFixed(5)}/${lon.toFixed(5)}`);
  } else {
    parts.push(t('sos.messageNoLocation'));
  }
  for (const f of ['name', 'bloodType', 'allergies', 'meetingPoint'] as const) {
    if (p[f] && (!publicOnly || p.publicFields.includes(f))) parts.push(`${t(`me.${f}`)}: ${p[f]}`);
  }
  return parts.join('\n');
}

/**
 * The number to text/call: an extension ("ext 22", "x22", ",22") is cut off rather than glued onto
 * the number, which would dial someone else. Keeps a leading + only.
 */
export function dialable(phone: string): string {
  const main = phone.split(/\s*(?:ext\.?|extension|x|,|;|#)\s*\d/i)[0];
  const digits = main.replace(/[^\d+]/g, '');
  return digits.startsWith('+') ? `+${digits.slice(1).replace(/\+/g, '')}` : digits.replace(/\+/g, '');
}

/** sms: link for all SOS contacts. iOS and Android use different multi-recipient forms. */
export function sosLink(p: Profile, body: string): string | null {
  const numbers = sosContacts(p).map((c) => dialable(c.phone)).filter((n) => n.replace(/\D/g, '').length >= 3);
  if (numbers.length === 0) return null;
  const text = encodeURIComponent(body);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return numbers.length > 1 ? `sms://open?addresses=${numbers.join(',')}&body=${text}` : `sms:${numbers[0]}&body=${text}`;
  return `sms:${numbers.join(',')}?body=${text}`;
}
