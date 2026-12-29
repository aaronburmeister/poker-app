import { useMemo } from 'react';
import type { Card, GameState, PlayerState } from '@poker/shared';
import { POSITION_NAMES, rangeFraction } from '@poker/shared';
import { GUIDE_BY_ID, guideFor, type GuideId } from '../learning/positionGuide';
import {
  analyzeSpot, getHandDistribution, type PreflopTier, type Recommendation,
} from '../learning/advisor';
import { sprBand } from '../learning/spotContext';
import { WhyList } from './WhyList';

const TIER_COLOR: Record<PreflopTier, string> = {
  Premium:     '#f59e0b',
  Strong:      '#6ee7b7',
  Playable:    '#93c5fd',
  Speculative: '#c4b5fd',
  Weak:        '#f87171',
};

const ACTION_COLOR: Record<Recommendation['action'], string> = {
  FOLD:  '#f87171',
  CALL:  '#93c5fd',
  RAISE: '#6ee7b7',
  CHECK: '#c4b5fd',
  BET:   '#6ee7b7',
};

const TEXTURE_NAME = { dry: 'Dry', medium: 'In between', wet: 'Wet' } as const;

// ── Main component ────────────────────────────────────────────────────────────

interface Props {
  state: GameState;
  /** Open the Position Guide at a section */
  onOpenPositionGuide?: (id: GuideId) => void;
  /** Phones: a one-line summary that expands into the full panel */
  compact?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
}

function fmtChips(n: number) { return n.toLocaleString(); }
function shareText(share: number) {
  return share < 0.01 ? 'under 1% of hands' : `about ${pct(share * 100)} of hands`;
}
function pct(n: number) { return `${Math.round(n)}%`; }

export function OddsPanel({ state, ...rest }: Props) {
  if (!state.isMyTurn) return null;

  const me = state.players.find(p => p.id === state.myPlayerId);
  if (!me || me.status !== 'active') return null;

  const myCards = me.cards.filter((c): c is Card => c !== null);
  if (myCards.length < 2) return null;

  return <OddsPanelBody state={state} me={me} myCards={myCards} {...rest} />;
}

// Hooks live here, below the early returns above, so they run on every render of this component
function OddsPanelBody({ state, me, myCards, onOpenPositionGuide, compact, expanded, onToggle }: Omit<Props, 'state'> & {
  state: GameState;
  me: PlayerState;
  myCards: Card[];
}) {
  const {
    callAmount, currentPot, priceRole, potAfterCall, outOfReach, potOddsPct, implied, spr, texture, onRiver,
    preflopStrength, betLevel, facing, headsUp, position, postflopPosition, myHandKey, canRaise, opponents, toAct, postflopInfo,
    equityMultiplier, hitPct, splitPct, hasSidePots, preflopNote, outs, cleanOuts, isMadeHand, equityPct, recommendation, chartCheck, inChart,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  } = useMemo(() => analyzeSpot(state, me, myCards), [state]);
  const community = state.communityCards;
  const guide = position ? GUIDE_BY_ID[guideFor(position, headsUp)] : null;

  const cardKey = myCards.map(c => `${c.rank}${c.suit}`).join(',');
  const boardKey = community.map(c => `${c.rank}${c.suit}`).join(',');
  // Enumerating every runout is the expensive part — only redo it when the cards change
  const distribution = useMemo(
    () => (community.length < 3 ? null : getHandDistribution(myCards, community)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cardKey, boardKey],
  );

  const panel = (
    <div className="odds-panel">
      <div className="odds-title">Odds Assistant</div>

      {/* ── Position ── */}
      {position && guide && (
        <div className="odds-section">
          <div className="odds-row">
            <span className="odds-label">Position</span>
            <span className="odds-value">
              {POSITION_NAMES[position]} ({position}){headsUp && position === 'BTN' ? ', also the small blind' : ''}
            </span>
            {onOpenPositionGuide && (
              <button className="odds-guide-link" onClick={() => onOpenPositionGuide(guide.id)}>
                Guide
              </button>
            )}
          </div>
          <div className="odds-row">
            <span className="odds-label" />
            <span className="odds-small">
              {postflopPosition && <strong>{postflopPosition.label}. </strong>}
              <span className="odds-muted">
                {!postflopInfo ? preflopNote ?? guide.summary : postflopPosition?.text ?? 'No more betting: everyone else is all-in.'}
              </span>
            </span>
          </div>
          {chartCheck && (
            <div className="odds-row">
              <span className="odds-label">{chartCheck.label}</span>
              <span className="odds-value" style={{ color: inChart ? '#6ee7b7' : '#f87171' }}>
                {inChart ? '✓' : '✗'} {myHandKey} is {inChart ? '' : 'not '}in range
                <span className="odds-muted"> (~{Math.round(rangeFraction(chartCheck.range.hands) * 100)}% of hands)</span>
              </span>
            </div>
          )}
        </div>
      )}

      {/* ── Preflop strength ── */}
      {preflopStrength && (
        <div className="odds-section">
          <div className="odds-row">
            <span className="odds-label">Starting hand</span>
            <span className="odds-value">{preflopStrength.label}</span>
          </div>
          <div className="odds-row">
            <span className="odds-label">Strength</span>
            <span className="odds-value" style={{ color: TIER_COLOR[preflopStrength.tier] }}>
              {preflopStrength.tier}
            </span>
          </div>
          {betLevel >= 2 && (
            <div className="odds-row">
              <span className="odds-label">Action</span>
              <span className="odds-value" style={{ color: '#fbbf24' }}>
                Facing {facing}
              </span>
            </div>
          )}
        </div>
      )}

      {/* ── Postflop hand + outs ── */}
      {postflopInfo && (
        <div className="odds-section">
          <div className="odds-row">
            <span className="odds-label">Your hand</span>
            <span className="odds-value">{postflopInfo.handName}</span>
          </div>
          {postflopInfo.handNote && (
            <div className="odds-row">
              <span className="odds-label" />
              <span className="odds-muted odds-small">{postflopInfo.handNote}</span>
            </div>
          )}
          {texture && (
            <div className="odds-row">
              <span className="odds-label">Board</span>
              <span className="odds-value">
                {TEXTURE_NAME[texture.kind]}<span className="odds-muted"> ({texture.features})</span>
              </span>
            </div>
          )}
          {spr !== null && canRaise && (
            <div className="odds-row">
              <span className="odds-label">Stack ÷ pot</span>
              <span className="odds-value">
                {spr < 10 ? spr.toFixed(1) : Math.round(spr)}<span className="odds-muted"> (SPR, {sprBand(spr)})</span>
              </span>
            </div>
          )}
          {!onRiver && (
            <>
              <div className="odds-row">
                <span className="odds-label">Outs</span>
                <span className="odds-value">
                  {outs} total
                  {outs > 0 && (
                    <span className="odds-muted">
                      {cleanOuts === outs
                        ? ' (all clean)'
                        : ` (${cleanOuts} clean, ${outs - cleanOuts} dirty)`}
                    </span>
                  )}
                </span>
              </div>
              {!isMadeHand && cleanOuts > 0 && (
                <div className="odds-row">
                  <span className="odds-label" />
                  <span className="odds-muted odds-small">
                    Quick maths: {cleanOuts} clean × {equityMultiplier} ≈ {cleanOuts * equityMultiplier}% to hit{' '}
                    {equityMultiplier === 4 ? 'by the river' : 'on the next card'} (exactly {pct(hitPct)})
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── Equity against their likely hands ── */}
      <div className="odds-section">
        <div className="odds-row">
          <span className="odds-label">Equity</span>
          <span className="odds-value">
            ~{pct(equityPct)}
            <span className="odds-muted">
              {' '}to win vs {opponents.length} opponent{opponents.length !== 1 ? 's' : ''}
              {toAct > 0 && ` (${toAct} still to act, assumed to fold)`}
            </span>
          </span>
        </div>
        {(hasSidePots || splitPct >= 10) && (
          <div className="odds-row">
            <span className="odds-label" />
            <span className="odds-muted odds-small">
              {hasSidePots
                ? 'Someone is all-in for less, so this is your average share of the main pot and side pots'
                : `Includes your share of split pots, which happen about ${pct(splitPct)} of the time`}
            </span>
          </div>
        )}
        <div className="odds-row">
          <span className="odds-label">Likely hands</span>
          <span className="odds-small odds-likely">
            {opponents.filter(o => o.story).map(o => (
              <span key={o.id}>
                {o.name}: {shareText(o.share)} <span className="odds-muted">({o.story})</span>
              </span>
            ))}
            {opponents.some(o => !o.story) && (
              <span className="odds-muted">
                {opponents.every(o => !o.story) ? 'Any two cards: nobody has shown anything yet' : 'Others: any two cards'}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* ── Pot odds ── */}
      {priceRole === 'chart' && (
        <div className="odds-section">
          <div className="odds-row">
            <span className="odds-label">Pot odds</span>
            <span className="odds-muted odds-small">
              Not what decides this. Nobody has called or raised yet, so it's raise or fold, and the opening range decides.
              {recommendation.action === 'RAISE' && ` If everyone folds, you win the ${fmtChips(currentPot)} in the pot.`}
            </span>
          </div>
        </div>
      )}
      {(priceRole === 'decides' || priceRole === 'raise') && (
        <div className="odds-section">
          <div className="odds-row">
            <span className="odds-label">Pot odds</span>
            <span className="odds-value">
              Call {fmtChips(callAmount)} for a pot of {fmtChips(potAfterCall)} → need {pct(potOddsPct)}
            </span>
          </div>
          {priceRole === 'raise' && (
            <div className="odds-row">
              <span className="odds-label" />
              <span className="odds-muted odds-small">
                That's the price of calling. A raise can also win the pot when they fold
              </span>
            </div>
          )}
          {outOfReach > 0 && (
            <div className="odds-row">
              <span className="odds-label" />
              <span className="odds-muted odds-small">
                You can't cover the bet, so {fmtChips(outOfReach)} chips in the pot aren't yours to win
              </span>
            </div>
          )}
          {implied && implied.needMore > 0 && (
            <div className="odds-row">
              <span className="odds-label">Implied</span>
              <span className="odds-muted odds-small">
                To make this call worthwhile you need to win about {fmtChips(implied.needMore)} more when you hit;
                the effective stack behind is {fmtChips(implied.behind)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* ── Recommendation ── */}
      <div className="odds-recommendation" style={{ borderColor: ACTION_COLOR[recommendation.action] }}>
        <span className="odds-action" style={{ color: ACTION_COLOR[recommendation.action] }}>
          {recommendation.callName ?? recommendation.action}
        </span>
        <span className="odds-reason">
          {recommendation.reason}
        </span>
        {recommendation.raiseSuggestion && (
          <span className="odds-raise-suggestion">
            Suggested sizing: {fmtChips(recommendation.raiseSuggestion.min)}
            {recommendation.raiseSuggestion.min !== recommendation.raiseSuggestion.max &&
              `–${fmtChips(recommendation.raiseSuggestion.max)}`} chips
            <span className="odds-muted"> ({recommendation.raiseSuggestion.label})</span>
          </span>
        )}
        {/* A new decision starts closed */}
        <WhyList
          key={`${state.handNumber}:${state.handLog.length}`}
          points={recommendation.why ?? []}
          onOpenPositionGuide={onOpenPositionGuide}
        />
      </div>

      {/* ── Hand distribution ── */}
      {distribution && distribution.length > 0 && (
        <div className="odds-section">
          <div className="odds-dist-title">
            {onRiver ? 'Final hand' : `Possible hands by river`}
          </div>
          {distribution.map(d => (
            <div key={d.rank} className="odds-dist-row">
              <span className="odds-dist-label">{d.rank}</span>
              <div className="odds-dist-bar-track">
                <div className="odds-dist-bar" style={{ width: `${d.pct}%` }} />
              </div>
              <span className="odds-dist-pct">{d.pct}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
  if (!compact) return panel;

  return (
    <div className="odds-compact">
      {expanded && panel}
      <button className="odds-strip" onClick={onToggle} aria-expanded={expanded}>
        <span className="odds-strip-label">Assistant</span>
        <span className="odds-action" style={{ color: ACTION_COLOR[recommendation.action] }}>
          {recommendation.callName ?? recommendation.action}
        </span>
        <span className="odds-strip-numbers">
          {/* Only the numbers behind the advice: a price that doesn't matter looks like a contradiction */}
          {priceRole === 'chart' ? `${inChart ? 'In' : 'Not in'} opening range`
            : `~${pct(equityPct)} equity${priceRole === 'decides' ? ` · need ${pct(potOddsPct)}` : ''}`}
        </span>
        <span className="odds-strip-hint">{expanded ? 'Hide ▾' : 'Details ▴'}</span>
      </button>
    </div>
  );
}
