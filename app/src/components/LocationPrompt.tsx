/**
 * Shown when the phone is offline and has no location fix: GPS works without internet, but
 * airplane mode often switches Location off too. Explains how to turn it back on.
 */
import { MapPinOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { retryLocation } from '../hooks/useGeolocation';
import { useApp } from '../store/appStore';

const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);

export function LocationPrompt() {
  const { t } = useTranslation();
  const online = useApp((s) => s.online);
  const position = useApp((s) => s.position);
  const error = useApp((s) => s.positionError);
  // Give GPS a few seconds to get a first fix before nagging.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setWaited(true), 6000);
    return () => clearTimeout(id);
  }, []);

  if (position || online || !(error || waited)) return null;
  return (
    <section role="alert" data-testid="location-prompt"
      className="flex flex-col gap-2 rounded-card border border-info-soft-border bg-info-soft p-[14px] text-info-soft-text">
      <p className="inline-flex items-center gap-2 text-[15px] font-semibold text-text">
        <MapPinOff size={20} strokeWidth={2.2} aria-hidden className="text-info" /> {t('locationPrompt.title')}
      </p>
      <p className="text-[13px]">{t('locationPrompt.body')}</p>
      <p className="text-[13px]">{isIos ? t('locationPrompt.ios') : t('locationPrompt.android')}</p>
      {error === 'denied' && <p className="text-[13px]">{t('locationPrompt.denied')}</p>}
      <button type="button" onClick={retryLocation} className="h-11 rounded-[10px] bg-info text-[13px] font-bold text-bg">
        {t('locationPrompt.retry')}
      </button>
    </section>
  );
}
