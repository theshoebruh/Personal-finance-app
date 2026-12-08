import { createContext, useContext, useEffect } from 'react';

/** Set by Layout: turns focus mode (tab bar hidden) on or off. */
export const FocusModeContext = createContext<(on: boolean) => void>(() => {});

/**
 * Focus mode for multi-step flows (Import steps 2–4): while `on` is true the phone tab bar is
 * hidden (`.app-shell[data-flow="focus"]`), so a stray tap can't abandon the flow. Turns itself
 * off when the page unmounts. Usage: `useFocusMode(step >= 2 && step <= 4);`
 */
export function useFocusMode(on: boolean) {
  const set = useContext(FocusModeContext);
  useEffect(() => {
    if (!on) return;
    set(true);
    return () => set(false);
  }, [on, set]);
}
