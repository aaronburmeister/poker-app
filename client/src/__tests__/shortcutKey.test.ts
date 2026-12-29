import { describe, it, expect } from 'vitest';
import { shortcutKey } from '../shortcutKey';

const press = (key: string, more: object = {}) =>
  shortcutKey({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: null, ...more });

describe('shortcut keys', () => {
  it('reads a plain key press, with caps lock or without', () => {
    expect(press('f')).toBe('f');
    expect(press('F')).toBe('f');
    expect(press('Escape')).toBe('escape');
  });

  it("leaves the browser's own shortcuts alone (Ctrl+R, Cmd+C)", () => {
    expect(press('r', { ctrlKey: true })).toBeNull();
    expect(press('c', { metaKey: true })).toBeNull();
    expect(press('f', { altKey: true })).toBeNull();
  });

  it('ignores a held key and typing in a field', () => {
    expect(press('c', { repeat: true })).toBeNull();
    expect(press('f', { target: { tagName: 'INPUT' } })).toBeNull();
    expect(press('f', { target: { tagName: 'BUTTON' } })).toBe('f');
  });
});
