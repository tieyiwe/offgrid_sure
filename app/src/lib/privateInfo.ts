/**
 * The phone lock over private info (home, medical, contacts). Unlocking asks for the phone's own
 * fingerprint / Face ID / PIN and opens private info for this session (it closes again when the
 * app has been in the background for a while, see App.tsx).
 */
import { verifyPhoneLock } from './cardLock';
import { useApp } from '../store/appStore';

/** Whether private info is locked right now (a lock is set and not opened this session). */
export const privateLocked = (): boolean => {
  const s = useApp.getState();
  return !!s.profile.lock && !s.unlocked;
};

/** Ask for fingerprint / Face ID / PIN; on success the private info opens for this session. */
export async function unlockPrivateInfo(): Promise<boolean> {
  const lock = useApp.getState().profile.lock;
  if (!lock || useApp.getState().unlocked) return true;
  const ok = await verifyPhoneLock(lock.credentialId);
  if (ok) useApp.getState().set({ unlocked: true });
  return ok;
}
