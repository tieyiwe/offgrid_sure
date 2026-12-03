/** i18n setup: English + French bundled in the app (no network), language follows the device. */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import fr from './fr.json';

export const LANGUAGES = ['en', 'fr'] as const;

const stored = (() => {
  try {
    return localStorage.getItem('lang');
  } catch {
    return null;
  }
})();
const device = navigator.language.slice(0, 2);

/** Only languages we ship; anything else stored (or a damaged value) falls back to the device. */
const isLanguage = (v: string | null): v is (typeof LANGUAGES)[number] => (LANGUAGES as readonly (string | null)[]).includes(v);
const initial = isLanguage(stored) ? stored : device === 'fr' ? 'fr' : 'en';

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, fr: { translation: fr } },
  lng: initial,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});
// index.html says lang="en"; a French phone would otherwise have its screen reader read the
// French interface with English pronunciation until the user switched language by hand.
document.documentElement.lang = initial;

export function setLanguage(lang: (typeof LANGUAGES)[number]): void {
  void i18n.changeLanguage(lang);
  document.documentElement.lang = lang;
  try {
    localStorage.setItem('lang', lang);
  } catch {
    /* storage unavailable: language just won't persist */
  }
}

export default i18n;
