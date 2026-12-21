import { summarize, type SessionData } from '../learning/sessionSummary';

interface Props {
  session: SessionData | null;
}

function signed(n: number, digits = 1): string {
  const s = Math.abs(n).toFixed(digits);
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : s;
}

function bb(n: number): string {
  return `${signed(n)} BB`;
}

export function SessionSummaryCard({ session }: Props) {
  if (!session || session.hands === 0) {
    return (
      <div className="session-card">
        <div className="session-heading">Session summary</div>
        <p className="session-line">No hands played yet. Your results and compliance score will show up here.</p>
      </div>
    );
  }

  const s = summarize(session);
  const compliance = s.compliancePct !== null ? Math.round(s.compliancePct) : null;

  return (
    <div className="session-card">
      <div className="session-heading">Session summary</div>
      <div className="session-title">{s.title.title}</div>
      <p className="session-line">{s.title.line}</p>

      <div className="session-stats">
        <div className="session-stat">
          <span className="session-label">Compliance score</span>
          <span className="session-value">
            {compliance !== null ? `${compliance}%` : '–'}
            <span className="session-muted">
              {' '}({s.decisions > 0 ? `${s.matched} of ${s.decisions}` : 'no'} decisions matched the Odds Assistant)
            </span>
          </span>
          {compliance !== null && (
            <div className="session-bar" aria-hidden>
              <div className="session-bar-fill" style={{ width: `${compliance}%` }} />
            </div>
          )}
        </div>

        <div className="session-stat">
          <span className="session-label">Win rate</span>
          <span className="session-value">
            <span className={s.netBb >= 0 ? 'session-up' : 'session-down'}>
              {s.bbPer100 !== null ? `${signed(s.bbPer100)} BB per 100 hands` : '–'}
            </span>
            <span className="session-muted"> ({bb(s.netBb)} over {s.hands} hand{s.hands === 1 ? '' : 's'})</span>
          </span>
        </div>

        <div className="session-stat">
          <span className="session-label">Hands won</span>
          <span className="session-value">
            {s.handsWon} of {s.hands}
            {s.handsWonPct !== null && <span className="session-muted"> ({Math.round(s.handsWonPct)}%)</span>}
          </span>
        </div>

        {s.games > 0 && (
          <div className="session-stat">
            <span className="session-label">Games won</span>
            <span className="session-value">{s.gamesWon} of {s.games}</span>
          </div>
        )}

        {s.biggestPot && (
          <div className="session-stat">
            <span className="session-label">Biggest pot</span>
            <span className="session-value">
              {s.biggestPot.chips.toLocaleString()} chips
              <span className="session-muted"> ({Math.round(s.biggestPot.bb)} BB, hand #{s.biggestPot.handNumber})</span>
            </span>
          </div>
        )}

        {(s.followedBbPerHand !== null || s.deviatedBbPerHand !== null) && (
          <div className="session-stat">
            <span className="session-label">Following the advice</span>
            <span className="session-value">
              {s.followedBbPerHand !== null
                ? <>Followed: <span className={s.followedBbPerHand >= 0 ? 'session-up' : 'session-down'}>{bb(s.followedBbPerHand)}</span> per hand <span className="session-muted">({s.followedHands} hands)</span></>
                : <span className="session-muted">Followed: too few hands</span>}
              <br />
              {s.deviatedBbPerHand !== null
                ? <>Went your own way: <span className={s.deviatedBbPerHand >= 0 ? 'session-up' : 'session-down'}>{bb(s.deviatedBbPerHand)}</span> per hand <span className="session-muted">({s.deviatedHands} hands)</span></>
                : <span className="session-muted">Went your own way: too few hands</span>}
            </span>
          </div>
        )}

        {s.topDeviation && (
          <div className="session-stat">
            <span className="session-label">Most common difference</span>
            <span className="session-value">
              {s.topDeviation.text.charAt(0).toUpperCase() + s.topDeviation.text.slice(1)}
              <span className="session-muted"> ({s.topDeviation.count}×)</span>
            </span>
          </div>
        )}
      </div>

      <p className="session-footnote">
        The compliance score compares your decisions with the Odds Assistant's rules of thumb, not perfect
        play, so going your own way is sometimes right. Results are in big blinds (BB) so they stay comparable
        as the blinds rise. Over a few dozen hands, luck still dominates.
      </p>
    </div>
  );
}
