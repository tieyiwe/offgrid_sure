/**
 * Before a big map download: a gentle nudge toward Wi-Fi (faster, saves mobile data on limited
 * plans) that never stands in the way. People can always download right away; losing someone
 * who wanted their map now is worse than a few hundred MB of data they chose to spend.
 *
 * Asks only when the phone says it is on mobile data, or can't tell (iPhone, most browsers),
 * and only while "Ask before using mobile data" is on (Maps settings, on by default).
 */
import { useApp } from '../store/appStore';

type Connection = { type?: string };
const connection = () => (navigator as Navigator & { connection?: Connection }).connection;

let answer: ((ok: boolean) => void) | null = null;

/** True when the download may start now (on Wi-Fi, setting off, or the person chose "Download now"). */
export async function confirmDownload(bytes?: number | null | (() => Promise<number | null>)): Promise<boolean> {
  const type = connection()?.type;
  if (!useApp.getState().profile.wifiOnly || type === 'wifi' || type === 'ethernet') return true;
  // The size is looked up only when we ask (a function), so Wi-Fi downloads start at once.
  const size = typeof bytes === 'function' ? await bytes().catch(() => null) : bytes ?? null;
  answer?.(false); // a newer request replaces an open one
  return new Promise((resolve) => {
    answer = resolve;
    useApp.getState().set({ dataPrompt: { bytes: size, cellular: type === 'cellular' } });
  });
}

/** Called by the dialog's buttons. */
export function answerDataPrompt(ok: boolean): void {
  useApp.getState().set({ dataPrompt: null });
  const a = answer;
  answer = null;
  a?.(ok);
}
