/**
 * Phone-lock protection for private info (contacts, home, private card fields), using the
 * phone's own fingerprint / Face ID / screen PIN via WebAuthn. No password to remember or
 * reset, nothing leaves the device, and it works offline: the check happens on the phone.
 *
 * This is a privacy screen against someone picking up the phone, not encryption of the data
 * at rest. If the user can't unlock, "remove lock" also wipes the private data it protected.
 */
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** Does this device offer fingerprint / Face ID / PIN to the app? */
export async function phoneLockAvailable(): Promise<boolean> {
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

/** Registers the phone lock; returns the credential id to store, or throws if cancelled. */
export async function createPhoneLock(): Promise<string> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: 'OffgridSure', id: location.hostname },
      user: { id: random(16), name: 'offgridsure-card', displayName: 'OffgridSure private info' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error('cancelled');
  return b64(cred.rawId);
}

/** Asks for fingerprint / Face ID / PIN. Resolves true only if the phone verified the user. */
export async function verifyPhoneLock(credentialId: string): Promise<boolean> {
  try {
    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        allowCredentials: [{ type: 'public-key', id: unb64(credentialId) }],
        userVerification: 'required',
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null;
    const flags = assertion ? new Uint8Array((assertion.response as AuthenticatorAssertionResponse).authenticatorData)[32] : 0;
    return (flags & 0x04) !== 0; // UV bit: the user really was verified (not just present)
  } catch {
    return false;
  }
}
