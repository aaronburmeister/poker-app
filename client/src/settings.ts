export interface Settings {
  /** Show the Odds Assistant panel on your turn */
  showOdds: boolean;
  /** Reveal every player's cards when a hand ends, including folded hands */
  revealAllHands: boolean;
  /** Show each player's session stats (VPIP/PFR and a style read) on their seat */
  showStats: boolean;
  /** Four-color deck: diamonds blue and clubs green, so no two suits share a color */
  fourColorDeck: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  showOdds: false,
  revealAllHands: true,
  showStats: true,
  fourColorDeck: false,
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
      showStats: typeof stored.showStats === 'boolean' ? stored.showStats : DEFAULT_SETTINGS.showStats,
      fourColorDeck: typeof stored.fourColorDeck === 'boolean'
        ? stored.fourColorDeck
        : DEFAULT_SETTINGS.fourColorDeck,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}
