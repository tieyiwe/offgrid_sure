/**
 * Contact support: a short form (email, issue, up to 175 words) sent to the owner's admin as a
 * ticket. Opens from the Me and Maps tabs and from some error messages. What is typed is kept on
 * this phone until it is sent, so going offline or closing the screen never loses it.
 */
import { CheckCircle2, LifeBuoy, Lock, WifiOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { currentLicense, PAYMENTS_ON } from '../lib/billing';
import {
  clearDraft, countWords, loadDraft, MAX_OTHER, MAX_WORDS, saveDraft, sendSupport, SUPPORT_ISSUES, type SupportAppInfo,
  type SupportDraft, SupportError, type SupportIssue, supportProblem,
} from '../lib/support';
import { useApp } from '../store/appStore';

const close = () => useApp.getState().set({ supportOpen: false, supportIssue: null });
const input = 'h-12 w-full rounded-[12px] border border-border bg-bg px-3 text-[16px] text-text placeholder:text-text-muted'; // 16px: iOS zooms into smaller inputs
const CODE_RE = /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/;

/** What support needs to know about this app (no location, no device id). */
/**
 * App facts sent with a request. The app version and whether paid maps are on always go (they
 * say nothing about the person); the state maps on this phone and the restore code go only when
 * "Include my app details" stays ticked (it is shown, with the exact values, above Send).
 */
function appInfo(includeDetails: boolean): SupportAppInfo {
  const version = (import.meta.env.VITE_APP_VERSION as string | undefined)?.slice(0, 40);
  const { maps, code } = appDetails();
  return {
    ...(version ? { version } : {}),
    payments: PAYMENTS_ON ? 'on' : 'off',
    ...(includeDetails ? { maps, ...(code ? { code } : {}) } : { maps: [] }),
  };
}

/** The optional details: state maps on this phone and the restore code (if any). */
function appDetails(): { maps: string[]; code?: string } {
  const pack = useApp.getState().pack;
  const code = currentLicense()?.code;
  return {
    maps: pack.status === 'ready' ? pack.regions.map((r) => r.manifest.id).slice(0, 60) : [],
    ...(code && CODE_RE.test(code) ? { code } : {}),
  };
}

/** Pops a link to this screen under an error message (e.g. a failed download or restore). */
export function SupportLink({ issue }: { issue: SupportIssue }) {
  const { t } = useTranslation();
  return (
    <button type="button" data-testid="support-link" onClick={() => useApp.getState().set({ supportOpen: true, supportIssue: issue })}
      className="inline-flex min-h-11 items-center gap-1.5 self-start text-[13px] font-semibold text-accent-text underline">
      <LifeBuoy size={16} aria-hidden /> {t('support.title')}
    </button>
  );
}

/** "Contact support" card for the Me and Maps tabs. */
export function SupportEntry() {
  const { t } = useTranslation();
  return (
    <button type="button" data-testid="open-support" onClick={() => useApp.getState().set({ supportOpen: true, supportIssue: null })}
      className="flex min-h-[52px] items-center gap-3 rounded-card border border-border bg-surface px-[14px] py-3 text-left">
      <LifeBuoy size={20} strokeWidth={2.2} aria-hidden className="shrink-0 text-accent-text" />
      <span className="flex-1">
        <span className="block text-[15px] font-semibold text-text">{t('support.title')}</span>
        <span className="block text-[13px] text-text-2">{t('support.entryHint')}</span>
      </span>
    </button>
  );
}

export function SupportScreen() {
  const { t, i18n } = useTranslation();
  const online = useApp((s) => s.online);
  const preset = useApp((s) => s.supportIssue);
  const [draft, setDraft] = useState<SupportDraft>(() => {
    const d = loadDraft();
    return preset ? { ...d, issue: preset } : d;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [sent, setSent] = useState<{ id: string; email: string } | null>(null);
  const [includeDetails, setIncludeDetails] = useState(true);
  const details = appDetails();
  const detailsText = [
    details.maps.length ? t('support.details.maps', { list: details.maps.map((m) => m.replace(/^us-/, '').toUpperCase()).join(', ') }) : t('support.details.noMaps'),
    details.code ? t('support.details.code', { code: details.code }) : null,
  ].filter(Boolean).join(' · ');
  useEffect(() => { if (!sent) saveDraft(draft); }, [draft, sent]);

  const edit = (patch: Partial<SupportDraft>) => { setDraft((d) => ({ ...d, ...patch })); setError(null); };
  const words = countWords(draft.message);
  const tooLong = words > MAX_WORDS;
  const problem = supportProblem(draft);

  const submit = async () => {
    setTried(true);
    if (problem || !online) return;
    setBusy(true);
    setError(null);
    try {
      const id = await sendSupport(draft, i18n.language.startsWith('fr') ? 'fr' : 'en', appInfo(includeDetails));
      clearDraft();
      setSent({ id, email: draft.email.trim() });
    } catch (err) {
      const code = err instanceof SupportError ? err.message : '';
      setError(
        code === 'rate-limited' ? t('support.err.rateLimited')
          : code === 'bad-email' ? t('support.problem.email')
            : code.startsWith('bad-') || code === 'too-long' ? t('support.err.badInput')
              : code === 'network' ? t(navigator.onLine ? 'support.err.network' : 'support.offline')
                : t('support.err.generic'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={t('support.title')} data-testid="support-screen"
      className="safe-top safe-bottom fixed inset-0 z-50 overflow-y-auto bg-bg px-4">
      <div className="mx-auto flex max-w-[520px] flex-col gap-4 pb-8 pt-3">
        <header className="flex items-center justify-between">
          <h2 className="font-display text-[22px] font-bold text-text">{t('support.title')}</h2>
          <button type="button" onClick={close} aria-label={t('support.close')}
            className="grid h-11 w-11 place-items-center rounded-[12px] border border-border bg-surface text-text"><X size={20} aria-hidden /></button>
        </header>

        {sent ? (
          <section role="status" className="flex flex-col gap-3 rounded-card border border-success-soft-border bg-success-soft p-[16px]" data-testid="support-sent">
            <p className="inline-flex items-center gap-2 text-[18px] font-bold text-text">
              <CheckCircle2 size={22} aria-hidden className="text-success" /> {t('support.sentTitle')}
            </p>
            <p className="text-[14px] text-text-2">{t('support.sentId')}</p>
            <p className="rounded-[12px] border border-border bg-bg py-3 text-center font-mono text-[20px] font-bold tracking-wider text-text" data-testid="support-id">{sent.id}</p>
            <p className="text-[14px] text-text-2">{t('support.sentBody', { email: sent.email })}</p>
            <button type="button" onClick={close} className="h-12 rounded-[12px] bg-accent text-[16px] font-bold text-on-accent">{t('support.done')}</button>
          </section>
        ) : (
          <form className="flex flex-col gap-4" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <p className="text-[14px] text-text-2">{t('support.intro')}</p>

            {!online && (
              <p role="status" className="flex items-start gap-2 rounded-card border border-info-soft-border bg-info-soft p-[14px] text-[14px] text-info-soft-text" data-testid="support-offline">
                <WifiOff size={18} aria-hidden className="mt-0.5 shrink-0" />
                <span>{t('support.offline')} {t('support.draftKept')}</span>
              </p>
            )}

            <label className="flex flex-col gap-1.5">
              <span className="label-caps">{t('support.email')}</span>
              <input type="email" required value={draft.email} onChange={(e) => edit({ email: e.target.value })} autoComplete="email" inputMode="email"
                maxLength={254} className={input} data-testid="support-email" aria-invalid={tried && problem === 'email'} />
            </label>

            <fieldset className="flex flex-col gap-2">
              <legend className="label-caps mb-1.5">{t('support.issueLabel')}</legend>
              {SUPPORT_ISSUES.map((id) => (
                <label key={id} className={`flex min-h-12 items-center gap-3 rounded-[12px] border px-3 py-2 text-[15px] ${
                  draft.issue === id ? 'border-accent-soft-border bg-accent-soft text-text' : 'border-border bg-surface text-text'}`}>
                  <input type="radio" name="support-issue" value={id} checked={draft.issue === id} onChange={() => edit({ issue: id })}
                    className="h-5 w-5 shrink-0 accent-[#FF7A1A]" />
                  {t(`support.issue.${id}`)}
                </label>
              ))}
              {draft.issue === 'other' && (
                <input value={draft.issueOther} onChange={(e) => edit({ issueOther: e.target.value })} maxLength={MAX_OTHER}
                  placeholder={t('support.otherLabel')} aria-label={t('support.otherLabel')} className={input} data-testid="support-other" />
              )}
            </fieldset>

            <label className="flex flex-col gap-1.5">
              <span className="label-caps">{t('support.message')}</span>
              <textarea value={draft.message} onChange={(e) => edit({ message: e.target.value })} rows={6} maxLength={1500}
                placeholder={t('support.messageHint')} data-testid="support-message" aria-describedby="support-words"
                className="w-full rounded-[12px] border border-border bg-bg px-3 py-2.5 text-[16px] text-text placeholder:text-text-muted" />
              <span id="support-words" aria-live="polite" className={`self-end text-[12px] font-semibold ${tooLong ? 'text-danger-soft-text' : 'text-text-muted'}`}>
                {t('support.words', { n: words, max: MAX_WORDS })}
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-[12px] border border-border bg-surface px-3 py-2.5 text-[14px] text-text">
              <input type="checkbox" checked={includeDetails} onChange={(e) => setIncludeDetails(e.target.checked)}
                data-testid="support-details" className="mt-0.5 h-5 w-5 shrink-0 accent-[#FF7A1A]" />
              <span className="flex flex-col gap-0.5">
                <span className="font-semibold">{t('support.details.label')}</span>
                <span className="text-[12px] text-text-2" data-testid="support-details-text">{detailsText}</span>
                <span className="text-[12px] text-text-muted">{t('support.details.why')}</span>
              </span>
            </label>

            {tried && problem && <p role="alert" className="text-[13px] text-danger-soft-text">{t(`support.problem.${problem}`)}</p>}
            {!tried && tooLong && <p role="alert" className="text-[13px] text-danger-soft-text">{t('support.problem.tooLong')}</p>}
            {error && <p role="alert" className="text-[13px] text-danger-soft-text" data-testid="support-error">{error}</p>}

            <button type="submit" disabled={busy || tooLong || !online} data-testid="support-send"
              className="h-12 rounded-[12px] bg-accent text-[16px] font-bold text-on-accent disabled:opacity-40">
              {busy ? t('support.sending') : t('support.send')}
            </button>
            <p className="flex items-start gap-2 text-[12px] text-text-muted">
              <Lock size={14} aria-hidden className="mt-0.5 shrink-0" /> {t('support.privacy')}
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
