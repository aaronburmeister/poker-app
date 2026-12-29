import { useLayoutEffect, useRef } from 'react';
import type { Card, Rank } from '@poker/shared';
import { flipCard } from '../animation/flipCard';
import type { CardGlow } from '../learning/winningCards';

interface Props {
  card: Card | null;
  faceDown?: boolean;
  small?: boolean;
  /** How long to wait before turning over, in milliseconds */
  animDelay?: number;
  /** At showdown: part of the winning five, or a card that didn't play */
  glow?: CardGlow;
}

const SUIT_SYMBOL: Record<string, string> = {
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
  spades: '♠',
};

const RED_SUITS = new Set(['hearts', 'diamonds']);

function displayRank(rank: Rank): string {
  return rank === 'T' ? '10' : rank;
}

export function CardComponent({ card, faceDown, small, animDelay = 0, glow }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const prevFaceDown = useRef(faceDown);

  useLayoutEffect(() => {
    if (prevFaceDown.current && !faceDown && ref.current) flipCard(ref.current, animDelay);
    prevFaceDown.current = faceDown;
    // The delay only matters at the moment the card turns
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faceDown]);

  if (!card || faceDown) {
    return <div ref={ref} className={`card card-back ${small ? 'card-small' : ''}`} />;
  }

  const red = RED_SUITS.has(card.suit);
  const symbol = SUIT_SYMBOL[card.suit];
  const rank = displayRank(card.rank);

  return (
    <div
      ref={ref}
      className={`card card-face ${red ? 'card-red' : 'card-black'} card-${card.suit} ${small ? 'card-small' : ''} ${glow ? `card--${glow}` : ''}`}
    >
      <span className="card-corner card-tl">{rank}<br />{symbol}</span>
      <span className="card-center">{symbol}</span>
      <span className="card-corner card-br">{rank}<br />{symbol}</span>
    </div>
  );
}
