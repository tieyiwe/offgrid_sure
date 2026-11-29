/** Builds the SOS text message and the sms: link that opens the phone's messaging app. */
import type { TFunction } from 'i18next';
import type { LonLat } from '../routing/geo';
import { type Profile, sosContacts } from './profile';

/** `publicOnly`: when private info is locked, the text carries only public card fields. */
export function sosMessage(p: Profile, position: LonLat | null, t: TFunction, publicOnly = false): string {
  const parts = [t('sos.message')];
  if (position) {
    const [lon, lat] = position;
    parts.push(t('sos.messageLocation', { lat: lat.toFixed(5), lon: lon.toFixed(5) }));
    parts.push(`https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=17/${lat.toFixed(5)}/${lon.toFixed(5)}`);
  } else {
    parts.push(t('sos.messageNoLocation'));
  }
  for (const f of ['name', 'bloodType', 'allergies', 'meetingPoint'] as const) {
    if (p[f] && (!publicOnly || p.publicFields.includes(f))) parts.push(`${t(`me.${f}`)}: ${p[f]}`);
  }
  return parts.join('\n');
}

/** sms: link for all SOS contacts. iOS and Android use different multi-recipient forms. */
export function sosLink(p: Profile, body: string): string | null {
  const numbers = sosContacts(p).map((c) => c.phone.replace(/[^\d+]/g, ''));
  if (numbers.length === 0) return null;
  const text = encodeURIComponent(body);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return numbers.length > 1 ? `sms://open?addresses=${numbers.join(',')}&body=${text}` : `sms:${numbers[0]}&body=${text}`;
  return `sms:${numbers.join(',')}?body=${text}`;
}
