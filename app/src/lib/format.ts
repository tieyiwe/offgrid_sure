/** Distance / duration formatting. English uses miles + feet (US market), French uses metric. */
import type { TFunction } from 'i18next';

export function formatDistance(metres: number, t: TFunction, lang: string): string {
  if (lang.startsWith('fr')) {
    return metres < 1000 ? t('units.m', { v: Math.round(metres / 10) * 10 }) : t('units.km', { v: (metres / 1000).toFixed(metres < 10_000 ? 1 : 0) });
  }
  const feet = metres * 3.28084;
  if (feet < 1000) return t('units.ft', { v: Math.round(feet / 10) * 10 });
  const miles = metres / 1609.34;
  return t('units.mi', { v: miles.toFixed(miles < 10 ? 1 : 0) });
}

export function formatDuration(seconds: number, t: TFunction): string {
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return t('units.min', { v: min });
  return t('units.h', { h: Math.floor(min / 60), m: min % 60 });
}

export function formatBytes(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}
