import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { GameState } from '@poker/shared';
import { chipMoves } from './chipMoves';
import { dealMoves } from './dealMoves';
import { flipCard } from './flipCard';
import { motionAllowed } from './motion';

/** A spot on the felt, in pixels from its top left corner */
interface Spot { x: number; y: number }

const EASE = 'cubic-bezier(0.3, 0, 0.2, 1)';

/** The middle of an element, measured on the felt */
function middleOf(el: Element | null | undefined, felt: HTMLElement): Spot | null {
  if (!el) return null;
  const f = felt.getBoundingClientRect(), r = el.getBoundingClientRect();
  return {
    x: r.left + r.width / 2 - f.left - felt.clientLeft,
    y: r.top + r.height / 2 - f.top - felt.clientTop,
  };
}

/** Slide a pile of chips across the layer, then remove it */
function slide(layer: HTMLElement, from: Spot, to: Spot, amount: number, delay: number, duration: number) {
  const chip = document.createElement('div');
  chip.className = 'player-bet';
  chip.textContent = amount.toLocaleString();
  chip.style.left = `${from.x}px`;
  chip.style.top = `${from.y}px`;
  chip.style.opacity = '0'; // until its turn, so a waiting side pot doesn't cover the pot
  layer.append(chip);
  const there = `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y}px))`;
  const animation = chip.animate(
    [
      { transform: 'translate(-50%, -50%)', opacity: 1 },
      { transform: there, opacity: 1, offset: 0.85 },
      { transform: there, opacity: 0 },
    ],
    { delay, duration, easing: EASE, fill: 'forwards' },
  );
  animation.onfinish = animation.oncancel = () => chip.remove();
}

/** Fly a face-down card from the dealer to where `card` lies, which stays hidden until then */
function dealCard(layer: HTMLElement, from: Spot, card: HTMLElement, to: Spot, delay: number, duration: number) {
  const flying = document.createElement('div');
  flying.className = 'card card-back card-flying';
  flying.style.left = `${to.x}px`;
  flying.style.top = `${to.y}px`;
  flying.style.width = `${card.offsetWidth}px`;
  flying.style.height = `${card.offsetHeight}px`;
  layer.append(flying);
  const animation = flying.animate(
    [
      { transform: `translate(calc(-50% + ${from.x - to.x}px), calc(-50% + ${from.y - to.y}px)) rotate(-40deg) scale(0.6)`, opacity: 1 },
      { transform: 'translate(-50%, -50%)', opacity: 1 },
    ],
    { delay, duration, easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)', fill: 'forwards' },
  );
  animation.onfinish = animation.oncancel = () => flying.remove();
  card.animate([{ opacity: 0 }, { opacity: 0 }], { duration: delay + duration });
}

/**
 * Moves cards and chips as events come in. Cards fly from the dealer to each seat, and yours
 * then turn over. Chips slide: a bet out from its seat, the bets into the pot at the end
 * of a street, and the pot to whoever won it.
 *
 * It draws straight into `layer` rather than through React state: these are decorations
 * that come and go on their own, and the table underneath always shows the true state.
 *
 * @param seenSeq events up to this number were already over when we (re)connected
 * @param betSpot where a player's bet sits, or null when it's beside their name (phones)
 */
export function useTableMotion(
  state: GameState,
  seenSeq: number,
  feltRef: RefObject<HTMLElement | null>,
  layerRef: RefObject<HTMLElement | null>,
  betSpot: (playerId: string) => { x: number; y: number } | null,
) {
  const lastSeq = useRef(0);

  useLayoutEffect(() => {
    const after = Math.max(lastSeq.current, seenSeq);
    const fresh = state.events.filter(e => e.seq > after);
    lastSeq.current = Math.max(after, state.events.at(-1)?.seq ?? 0);

    const felt = feltRef.current, layer = layerRef.current;
    if (!felt || !layer || fresh.length === 0 || !motionAllowed()) return;
    const seatOf = (id: string) =>
      [...felt.querySelectorAll('[data-seat]')].find(el => el.getAttribute('data-seat') === id);
    const plateOf = (id: string) => middleOf(seatOf(id)?.querySelector('.player-info'), felt);

    const deal = dealMoves(fresh);
    const dealer = deal && plateOf(deal.dealerId);
    if (deal && dealer) {
      for (const { playerId, card, delay, duration } of deal.cards) {
        const el = seatOf(playerId)?.querySelectorAll<HTMLElement>('.player-cards .card')[card];
        const to = middleOf(el, felt);
        if (el && to) dealCard(layer, dealer, el, to, delay, duration);
      }
      // Yours arrive face down, and turn over once you have both
      const mine = deal.cards.filter(c => c.playerId === state.myPlayerId).at(-1);
      if (mine) {
        seatOf(mine.playerId)?.querySelectorAll<HTMLElement>('.player-cards .card-face')
          .forEach(el => flipCard(el, mine.delay + mine.duration));
      }
    }

    const pot = middleOf(felt.querySelector('.pot-display'), felt);
    for (const move of chipMoves(fresh)) {
      const seat = plateOf(move.playerId);
      if (!seat || !pot) continue;
      const spot = betSpot(move.playerId);
      const bet = spot ? { x: (spot.x / 100) * felt.clientWidth, y: (spot.y / 100) * felt.clientHeight } : seat;

      if (move.kind === 'bet') {
        // The bet itself is on the table already: slide that in, rather than a copy
        const el = [...felt.querySelectorAll('[data-bet]')].find(el => el.getAttribute('data-bet') === move.playerId);
        el?.animate(
          [{ transform: `translate(calc(-50% + ${seat.x - bet.x}px), calc(-50% + ${seat.y - bet.y}px))` }, { transform: 'translate(-50%, -50%)' }],
          { duration: move.duration, easing: EASE },
        );
        continue;
      }
      const [from, to] = move.kind === 'collect' ? [move.fromSeat ? seat : bet, pot]
        : move.kind === 'return' ? [bet, seat]
        : [pot, seat];
      slide(layer, from, to, move.amount ?? 0, move.delay, move.duration);
    }
    // Once per state: betSpot and the refs are read as they are now
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
}
