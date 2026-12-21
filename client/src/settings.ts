export interface Settings {
  /** Show the Odds Assistant panel on your turn */
  showOdds: boolean;
  /** Reveal every player's cards when a hand ends, including folded hands */
  revealAllHands: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  showOdds: false,
  revealAllHands: true,
};

const KEY = 'poker.settings';

export function loadSettings(): Settings {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      showOdds: typeof stored.showOdds === 'boolean' ? stored.showOdds : DEFAULT_SETTINGS.showOdds,
      revealAllHands: typeof stored.revealAllHands === 'boolean'
        ? stored.revealAllHands
        : DEFAULT_SETTINGS.revealAllHands,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}
