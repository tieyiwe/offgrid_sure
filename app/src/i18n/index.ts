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

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, fr: { translation: fr } },
  lng: stored ?? (device === 'fr' ? 'fr' : 'en'),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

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
