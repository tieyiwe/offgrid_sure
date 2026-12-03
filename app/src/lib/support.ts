/**
 * Contact support: the form's rules, its on-device draft, and sending it to POST /api/support.
 *
 * Privacy: we send only what the person typed (email, issue, message) and the app facts that
 * help answer it: app version and whether paid maps are on; the state maps on this phone and the
 * restore code (if this phone has a plan) only while "Include my app details" is ticked (shown on
 * the form with the exact values). Never their location or the phone's id.
 * Server side: site/support.js (keep the issue list and limits in step).
 */

/** Issues offered in the form, in display order (labels: `support.issue.<id>` in i18n). */
export const SUPPORT_ISSUES = ['download', 'restore', 'payment', 'phones', 'search', 'gps', 'route', 'offline', 'other'] as const;
export type SupportIssue = (typeof SUPPORT_ISSUES)[number];

export const MAX_WORDS = 175;
export const MAX_CHARS = 1500;
export const MAX_OTHER = 80;
export const SUPPORT_EMAIL = 'info@offgridsure.com';

export interface SupportDraft {
  email: string;
  issue: SupportIssue | null;
  /** "Tell us in a few words" when the issue is Other. */
  issueOther: string;
  message: string;
}

export const EMPTY_DRAFT: SupportDraft = { email: '', issue: null, issueOther: '', message: '' };

/** Words in a message: runs of non-space characters (the server counts the same way). */
export const countWords = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** Same shape the server accepts (letters, digits and . _ % + ' - before the @). */
const EMAIL_RE = /^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

export type SupportProblem = 'email' | 'issue' | 'other' | 'message' | 'tooLong';

/** The first thing to fix before the form can be sent, or null when it is ready. */
export function supportProblem(d: SupportDraft): SupportProblem | null {
  const email = d.email.trim();
  if (email.length > 254 || !EMAIL_RE.test(email)) return 'email';
  if (!d.issue) return 'issue';
  if (d.issue === 'other' && (d.issueOther.trim().length === 0 || d.issueOther.trim().length > MAX_OTHER)) return 'other';
  if (!d.message.trim()) return 'message';
  if (countWords(d.message) > MAX_WORDS || d.message.trim().length > MAX_CHARS) return 'tooLong';
  return null;
}

// ---------- draft (this phone only) ----------

const DRAFT_KEY = 'supportDraft';

/** The unsent form, so going offline or closing the screen never loses what was typed. */
export function loadDraft(): SupportDraft {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Partial<SupportDraft> | null;
    if (!raw || typeof raw !== 'object') return EMPTY_DRAFT;
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    return {
      email: str(raw.email), issueOther: str(raw.issueOther), message: str(raw.message),
      issue: SUPPORT_ISSUES.includes(raw.issue as SupportIssue) ? (raw.issue as SupportIssue) : null,
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function saveDraft(d: SupportDraft): void {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* private mode: kept while the screen is open */ }
}

export function clearDraft(): void {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
}

// ---------- sending ----------

/** App facts sent with a request (no location, no device id). */
export interface SupportAppInfo {
  version?: string;
  maps?: string[];
  payments?: 'on' | 'off';
  code?: string;
}

/** Server or network failure: `code` is the server's error ('rate-limited', 'bad-email', ...) or 'network'. */
export class SupportError extends Error {}

/** Sends the request; resolves with the ticket id (e.g. "T-20261203-K7QM"). */
export async function sendSupport(d: SupportDraft, lang: 'en' | 'fr', app: SupportAppInfo): Promise<string> {
  let res: Response;
  try {
    res = await fetch('/api/support', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({
        email: d.email.trim(), issue: d.issue, ...(d.issue === 'other' ? { issueOther: d.issueOther.trim() } : {}),
        message: d.message.trim(), lang, app,
      }),
    });
  } catch {
    throw new SupportError('network');
  }
  const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!res.ok || !data.id) throw new SupportError(data.error ?? `http-${res.status}`);
  return data.id;
}
