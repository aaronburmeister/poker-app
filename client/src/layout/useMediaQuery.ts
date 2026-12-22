import { useSyncExternalStore } from 'react';

/** Phones in either orientation, and small windows: a slim top bar and docked actions */
export const COMPACT_QUERY = '(max-width: 700px), (max-height: 500px)';
/** Taller than wide: the table becomes an upright oval */
export const PORTRAIT_QUERY = '(orientation: portrait)';

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    onChange => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
  );
}
