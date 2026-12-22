import type { Settings } from '../settings';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
}

export function SettingsModal({ settings, onChange, onClose }: Props) {
  return (
    <div className="settings-overlay" onClick={e => e.currentTarget === e.target && onClose()}>
      <div className="settings-modal">
        <div className="settings-header">
          <span className="settings-title">Settings</span>
          <button className="rankings-close" onClick={onClose} aria-label="Close settings">✕</button>
        </div>
        <div className="settings-body">
          <div className="settings-section-title">Cards</div>

          <label className="settings-row">
            <div className="settings-label">
              <span className="settings-label-name">Four-color deck</span>
              <span className="settings-label-desc">
                Gives each suit its own color, so clubs and spades (or hearts and diamonds) can't be
                mixed up: <span className="suit-sample hh-suit-spades">♠ spades</span>,{' '}
                <span className="suit-sample hh-suit-hearts">♥ hearts</span>,{' '}
                <span className="suit-sample hh-suit-diamonds">♦ diamonds</span>,{' '}
                <span className="suit-sample hh-suit-clubs">♣ clubs</span>.
              </span>
            </div>
            <input
              type="checkbox"
              className="settings-toggle"
              checked={settings.fourColorDeck}
              onChange={e => onChange({ ...settings, fourColorDeck: e.target.checked })}
            />
          </label>

          <div className="settings-section-title">Learning tools</div>

          <label className="settings-row">
            <div className="settings-label">
              <span className="settings-label-name">Odds Assistant</span>
              <span className="settings-label-desc">
                Shows pot odds, outs, and equity estimates to help you learn when to call, raise, or fold.
              </span>
            </div>
            <input
              type="checkbox"
              className="settings-toggle"
              checked={settings.showOdds}
              onChange={e => onChange({ ...settings, showOdds: e.target.checked })}
            />
          </label>

          <label className="settings-row">
            <div className="settings-label">
              <span className="settings-label-name">Opponent stats</span>
              <span className="settings-label-desc">
                Shows each player's session stats on their seat: how often they play a hand and how
                often they raise. Click a seat's stats for the full table and how to read a player's
                style from it. The game-over screen shows the app's read on everyone.
              </span>
            </div>
            <input
              type="checkbox"
              className="settings-toggle"
              checked={settings.showStats}
              onChange={e => onChange({ ...settings, showStats: e.target.checked })}
            />
          </label>

          <label className="settings-row">
            <div className="settings-label">
              <span className="settings-label-name">Reveal all hands</span>
              <span className="settings-label-desc">
                When a hand ends, see everyone's cards, including folded hands and winners nobody
                called. In a real game these stay hidden; here you can check what your opponents
                were playing.
              </span>
            </div>
            <input
              type="checkbox"
              className="settings-toggle"
              checked={settings.revealAllHands}
              onChange={e => onChange({ ...settings, revealAllHands: e.target.checked })}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
