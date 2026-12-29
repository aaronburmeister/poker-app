type KeyPress = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat' | 'target'>;

const TYPING_IN = new Set(['INPUT', 'SELECT', 'TEXTAREA']);

/**
 * The key pressed, in lower case, or null when it isn't meant as a shortcut: part of a
 * browser shortcut like Ctrl+R or Ctrl+C, held down, or typed into a field.
 */
export function shortcutKey(e: KeyPress): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return null;
  if (TYPING_IN.has((e.target as Element | null)?.tagName ?? '')) return null;
  return e.key.toLowerCase();
}
