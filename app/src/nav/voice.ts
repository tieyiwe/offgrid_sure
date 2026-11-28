/** Spoken turn instructions using the device's built-in text-to-speech (works offline). */
import i18n from '../i18n';

export function speak(text: string): void {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = i18n.language.startsWith('fr') ? 'fr-FR' : 'en-US';
  u.rate = 1;
  window.speechSynthesis.cancel(); // newest instruction wins
  window.speechSynthesis.speak(u);
}

export function stopSpeaking(): void {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}
