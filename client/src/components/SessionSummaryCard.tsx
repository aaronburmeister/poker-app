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

/** River chances are often tiny, so keep a decimal below 10% */
function fmtChance(p: number): string {
  return `${p < 10 ? p.toFixed(1).replace(/\.0$/, '') : Math.round(p)}%`;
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

        <div className="session-stat">
          <span className="session-label">River luck</span>
          <span className="session-value">
            {s.luck.showdowns === 0 ? <span className="session-muted">No showdowns yet</span> : (
              <>
                {s.luck.rescues} rescue{s.luck.rescues === 1 ? '' : 's'}, {s.luck.badBeats} bad beat{s.luck.badBeats === 1 ? '' : 's'}
                <span className="session-muted"> (in {s.luck.showdowns} showdown{s.luck.showdowns === 1 ? '' : 's'})</span>
                <br />
                Luck score: <span className={s.luck.bb >= 0 ? 'session-up' : 'session-down'}>{bb(s.luck.bb)}</span>
              </>
            )}
          </span>
        </div>

        {s.luck.biggestRescue && (
          <div className="session-stat">
            <span className="session-label">Biggest rescue</span>
            <span className="session-value">
              Won with a {fmtChance(s.luck.biggestRescue.equityPct)} chance
              <span className="session-muted">
                {' '}({s.luck.biggestRescue.outs} out{s.luck.biggestRescue.outs === 1 ? '' : 's'}, hand #{s.luck.biggestRescue.handNumber})
              </span>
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
        play, so going your own way is sometimes right. A river rescue is a showdown you won after being behind
        before the last card; a bad beat is one you lost as the favourite. The luck score is what you won beyond
        what those odds were worth. Results are in big blinds (BB) so they stay comparable
        as the blinds rise. Over a few dozen hands, luck still dominates.
      </p>
    </div>
  );
}
