/** Tracks whether the device has a network connection (for the location prompt and status). */
import { useEffect } from 'react';
import { useApp } from '../store/appStore';

export function useOnline(): void {
  useEffect(() => {
    const update = () => useApp.getState().set({ online: navigator.onLine });
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
}
