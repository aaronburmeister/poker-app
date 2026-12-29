import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../settings';

function stubStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  });
  return store;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('settings', () => {
  it('four-color deck is off by default', () => {
    stubStorage();
    expect(loadSettings().fourColorDeck).toBe(false);
  });

  it('remembers the four-color deck', () => {
    stubStorage();
    saveSettings({ ...DEFAULT_SETTINGS, fourColorDeck: true });
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, fourColorDeck: true });
  });

  it('reveals only what a real game would by default, even if the old default was saved', () => {
    stubStorage({});
    expect(loadSettings().revealAllHands).toBe(false);
    stubStorage({ 'poker.settings': JSON.stringify({ showOdds: true, revealAllHands: true }) });
    expect(loadSettings()).toMatchObject({ showOdds: true, revealAllHands: false });
  });

  it('remembers turning on Reveal all hands', () => {
    stubStorage({});
    saveSettings({ ...DEFAULT_SETTINGS, revealAllHands: true });
    expect(loadSettings().revealAllHands).toBe(true);
  });

  it('keeps older saved settings and fills in the new one', () => {
    stubStorage({ 'poker.settings': JSON.stringify({ showOdds: true, revealAllHands: false, showStats: false }) });
    expect(loadSettings()).toEqual({ showOdds: true, revealAllHands: false, showStats: false, fourColorDeck: false });
  });
});
