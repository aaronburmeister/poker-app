import { useState } from 'react';
import type { Card, GamePhase, HandLogEntry, Position, ShowdownHandInfo, WinnerInfo } from '@poker/shared';
import type { ReviewedDecision } from '../learning/handReview';
import { POSITION_NAMES } from '@poker/shared';
import { actionWords } from '../learning/limping';
import { WhyList } from './WhyList';

export interface CompletedHand {
  handNumber: number;
  log: HandLogEntry[];
  winners: WinnerInfo[];
  communityCards: Card[];
  showdownHands?: Record<string, ShowdownHandInfo>;
  eliminatedPlayers: string[];
  /** Your hole cards, if you were dealt in (kept even when you fold) */
  myCards?: Card[];
  myPosition?: Position;
  /** The Odds Assistant's advice at each of your decisions, next to what you did */
  review?: ReviewedDecision[];
}

interface Props {
  history: CompletedHand[];
}

const SUIT_SYMBOL: Record<string, string> = {
  hearts: '♥', diamonds: '♦', clubs: '♣', spades: '♠',
};

// How many community cards are visible at the start of each street
const STREET_CARD_COUNT: Partial<Record<GamePhase, number>> = {
  flop: 3, turn: 4, river: 5, showdown: 5,
};

function cardStr(card: Card): string {
  const rank = card.rank === 'T' ? '10' : card.rank;
  return `${rank}${SUIT_SYMBOL[card.suit]}`;
}

function fmtChips(n: number): string {
  return n.toLocaleString();
}

function streetLabel(street: GamePhase): string {
  return street.charAt(0).toUpperCase() + street.slice(1);
}

function streetCardsText(street: GamePhase, communityCards: Card[]): string {
  const count = STREET_CARD_COUNT[street];
  if (!count) return '';
  return ` [${communityCards.slice(0, count).map(cardStr).join(',')}]`;
}

function adviceText(d: ReviewedDecision): string {
  const s = d.advice.raiseSuggestion;
  const size = s ? ` ${s.min === s.max ? fmtChips(s.min) : `${fmtChips(s.min)}–${fmtChips(s.max)}`}` : '';
  return `${d.advice.callName ?? d.advice.action}${size}`;
}

function verdictMark(d: ReviewedDecision): string {
  return d.verdict === 'matched' ? '✓' : d.verdict === 'differed' ? '≠' : '?';
}

function positionText(hand: CompletedHand): string {
  return hand.myPosition ? ` · ${POSITION_NAMES[hand.myPosition]} (${hand.myPosition})` : '';
}

function handToPlainText(hand: CompletedHand): string {
  const lines: string[] = [`Hand #${hand.handNumber}`];
  if (hand.myCards) lines.push(`Your hand: ${hand.myCards.map(cardStr).join(' ')}${positionText(hand)}`);
  lines.push('');

  let currentStreet: GamePhase | null = null;
  for (const entry of hand.log) {
    if (entry.street !== currentStreet) {
      currentStreet = entry.street;
      lines.push(`${streetLabel(entry.street)}${streetCardsText(entry.street, hand.communityCards)}`);
    }
    if (!entry.isStreetMarker) {
      const amt = entry.amount !== undefined ? ` ${fmtChips(entry.amount)}` : '';
      lines.push(`  ${entry.playerName} ${actionWords(hand.log, entry)}${amt}`);
    }
  }

  if (hand.showdownHands && Object.keys(hand.showdownHands).length > 0) {
    lines.push('');
    lines.push('Showdown');
    for (const info of Object.values(hand.showdownHands)) {
      const desc = info.handDescription ? ` — ${info.handDescription}` : '';
      lines.push(`  ${info.playerName}: ${info.cards.map(cardStr).join(' ')}${desc}${info.folded ? ' (folded)' : ''}`);
    }
  }

  lines.push('');
  for (const w of hand.winners) {
    const desc = w.handDescription ? ` (${w.handDescription})` : '';
    lines.push(`${w.playerName} wins ${fmtChips(w.amount)}${desc}`);
  }

  if (hand.eliminatedPlayers.length > 0) {
    lines.push('');
    for (const name of hand.eliminatedPlayers) {
      lines.push(`${name} was eliminated`);
    }
  }

  if (hand.review && hand.review.length > 0) {
    lines.push('', 'Your decisions (Odds Assistant advice vs what you did)');
    for (const d of hand.review) {
      lines.push(`  ${verdictMark(d)} ${streetLabel(d.street)}: advice ${adviceText(d)}; you: ${d.actual?.text ?? 'unknown'}`);
    }
  }

  return lines.join('\n');
}

function StreetLabel({ street, communityCards }: { street: GamePhase; communityCards: Card[] }) {
  const count = STREET_CARD_COUNT[street];
  const cards = count ? communityCards.slice(0, count) : [];
  return (
    <div className="hh-street-label">
      {streetLabel(street)}
      {cards.length > 0 && (
        <span className="hh-street-cards">
          {' ['}
          {cards.map((card, i) => (
            <span key={i} className={`hh-suit-${card.suit}`}>
              {cardStr(card)}{i < cards.length - 1 ? ',' : ''}
            </span>
          ))}
          {']'}
        </span>
      )}
    </div>
  );
}

function CardsInline({ cards, className }: { cards: Card[]; className?: string }) {
  return (
    <span className={className}>
      {cards.map((card, i) => (
        <span key={i} className={`hh-card hh-suit-${card.suit}`}>
          {cardStr(card)}{i < cards.length - 1 ? ' ' : ''}
        </span>
      ))}
    </span>
  );
}

const ADVICE_COLOR: Record<string, string> = {
  FOLD: '#f87171', CALL: '#93c5fd', RAISE: '#6ee7b7', CHECK: '#c4b5fd', BET: '#6ee7b7',
};

function HandReview({ review }: { review: ReviewedDecision[] }) {
  const matched = review.filter(d => d.verdict === 'matched').length;
  return (
    <div className="hh-result hh-review">
      <div className="hh-street-label">
        Your decisions
        <span className="hh-review-score"> · {matched} of {review.length} match the Odds Assistant</span>
      </div>
      {review.map((d, i) => (
        <div key={i} className={`hh-review-item hh-review-item--${d.verdict}`}>
          <div className="hh-review-head">
            <span className="hh-review-mark" aria-label={d.verdict}>{verdictMark(d)}</span>
            <span className="hh-review-street">{streetLabel(d.street)}</span>
            {d.board.length > 0 && <CardsInline cards={d.board} className="hh-review-board" />}
          </div>
          <div className="hh-review-line">
            <span className="hh-review-label">You</span>
            {d.actual?.text ?? 'Unknown'}
            {d.callAmount > 0 && <span className="hh-hand-desc"> (facing {fmtChips(d.callAmount)} into {fmtChips(d.pot)})</span>}
          </div>
          <div className="hh-review-line">
            <span className="hh-review-label">Advice</span>
            <strong style={{ color: ADVICE_COLOR[d.advice.action] }}>{adviceText(d)}</strong>
          </div>
          <div className="hh-review-reason">{d.advice.reason}</div>
          {d.sizingNote && <div className="hh-review-reason">{d.sizingNote}</div>}
          {d.advice.why && <div className="hh-review-reason"><WhyList points={d.advice.why} /></div>}
        </div>
      ))}
    </div>
  );
}

function HandEntry({ hand }: { hand: CompletedHand }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  function copy() {
    navigator.clipboard.writeText(handToPlainText(hand)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  }

  const winnerSummary = hand.winners
    .map(w => `${w.playerName} wins ${fmtChips(w.amount)}${w.handDescription ? ` (${w.handDescription})` : ''}`)
    .join(', ');

  let currentStreet: GamePhase | null = null;

  return (
    <div className="hh-hand">
      <div className="hh-hand-header" onClick={() => setExpanded(e => !e)}>
        <span className="hh-chevron">{expanded ? '▾' : '▸'}</span>
        <span className="hh-hand-title">Hand #{hand.handNumber}</span>
        {hand.myCards && <CardsInline cards={hand.myCards} className="hh-my-cards" />}
        <span className="hh-winner-summary">{winnerSummary}</span>
        <button
          className="btn btn-sm hh-copy-btn"
          onClick={e => { e.stopPropagation(); copy(); }}
        >
          {copied ? '✓' : 'Copy'}
        </button>
      </div>

      {expanded && (
        <div className="hh-hand-body">
          {hand.myCards && (
            <div className="hh-your-hand">
              Your hand: <CardsInline cards={hand.myCards} />{positionText(hand)}
            </div>
          )}
          {hand.log.map((entry, i) => {
            const showStreet = entry.street !== currentStreet;
            if (showStreet) currentStreet = entry.street;
            const amt = entry.amount !== undefined ? ` ${fmtChips(entry.amount)}` : '';
            return (
              <div key={i}>
                {showStreet && <StreetLabel street={entry.street} communityCards={hand.communityCards} />}
                {!entry.isStreetMarker && (
                  <div className="hh-log-entry">
                    <span className="hh-player-name">{entry.playerName}</span>
                    {' '}{actionWords(hand.log, entry)}{amt}
                  </div>
                )}
              </div>
            );
          })}

          {hand.showdownHands && Object.keys(hand.showdownHands).length > 0 && (
            <div className="hh-result">
              <div className="hh-street-label">Showdown</div>
              {Object.values(hand.showdownHands).map((info, i) => (
                <div key={i} className={`hh-log-entry ${info.folded ? 'hh-folded-hand' : ''}`}>
                  <span className="hh-player-name">{info.playerName}</span>
                  {': '}
                  {info.cards.map((card, j) => (
                    <span key={j} className={`hh-card hh-suit-${card.suit}`}>
                      {cardStr(card)}{' '}
                    </span>
                  ))}
                  {info.handDescription && <span className="hh-hand-desc">— {info.handDescription}</span>}
                  {info.folded && <span className="hh-hand-desc"> (folded)</span>}
                </div>
              ))}
            </div>
          )}

          <div className="hh-result">
            {hand.winners.map((w, i) => (
              <div key={i} className="hh-winner-line">
                {w.playerName} wins {fmtChips(w.amount)}
                {w.handDescription && <span className="hh-hand-desc"> — {w.handDescription}</span>}
              </div>
            ))}
          </div>

          {hand.review && hand.review.length > 0 && <HandReview review={hand.review} />}

          {hand.eliminatedPlayers.length > 0 && (
            <div className="hh-result">
              {hand.eliminatedPlayers.map((name, i) => (
                <div key={i} className="hh-eliminated-line">
                  {name} was eliminated
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Completed hands, newest first */
export function HandHistoryList({ history }: Props) {
  return (
    <div className="hh-list">
      {history.length === 0 && (
        <div className="hh-empty">No hands completed yet.</div>
      )}
      {history.map(hand => (
        <HandEntry key={hand.handNumber} hand={hand} />
      ))}
    </div>
  );
}

export function HandHistoryPanel({ history }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className={`hh-panel ${open ? 'hh-panel--open' : ''}`}>
      <button className="hh-toggle" onClick={() => setOpen(o => !o)}>
        📋 History {history.length > 0 && `(${history.length})`}
      </button>

      {open && <HandHistoryList history={history} />}
    </div>
  );
}
