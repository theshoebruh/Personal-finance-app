import { useCallback, useSyncExternalStore } from 'react';

/**
 * Which account Home (and the group pages) show: an account id, or '' for all spendable accounts.
 * Remembered on this device; every page using it updates together.
 */
const KEY = 'homeAccount';
const EVENT = 'home-account-change';

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}
let fallback = '';

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function useHomeAccount(): [string, (id: string) => void] {
  const value = useSyncExternalStore(subscribe, () => read() || fallback);
  const set = useCallback((id: string) => {
    fallback = id;
    try {
      if (id) localStorage.setItem(KEY, id);
      else localStorage.removeItem(KEY);
    } catch {
      // Storage unavailable: the choice lasts until the page is closed.
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [value, set];
}
