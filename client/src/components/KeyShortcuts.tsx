import { useEffect, useRef } from 'react';
import { shortcutKey } from '../shortcutKey';

/** Panels that cover the table: keys shouldn't play the hand behind them */
const OVERLAYS = '.rankings-overlay, .settings-overlay';

/** Runs `actions[key]` when that key is pressed. Render it only while those actions make sense. */
export function KeyShortcuts({ actions }: { actions: Partial<Record<string, () => void>> }) {
  const latest = useRef(actions);
  useEffect(() => { latest.current = actions; });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const key = shortcutKey(e);
      if (key && !document.querySelector(OVERLAYS)) latest.current[key]?.();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return null;
}
