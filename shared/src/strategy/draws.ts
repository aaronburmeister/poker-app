import type { Card, Rank } from '../types';

const RANK_NUM: Record<Rank, number> = {
  '2': 0, '3': 1, '4': 2, '5': 3, '6': 4, '7': 5, '8': 6, '9': 7, 'T': 8, 'J': 9, 'Q': 10, 'K': 11, 'A': 12,
};

/**
 * Whether two hole cards make a strong draw with this board: four to a flush or an
 * open-ended straight draw, using at least one hole card and not already made. Only
 * before the river (there's nothing left to draw to after it).
 */
export function hasDraw(hole: Card[], board: Card[]): boolean {
  if (board.length < 3 || board.length >= 5) return false;
  return flushDraw(hole, board) || openEnded(hole, board);
}

export function flushDraw(hole: Card[], board: Card[]): boolean {
  for (const suit of new Set(hole.map(c => c.suit))) {
    const n = hole.filter(c => c.suit === suit).length + board.filter(c => c.suit === suit).length;
    if (n === 4) return true;
  }
  return false;
}

/** Bit r set for each rank present, 2 = bit 0 … A = bit 12 */
function rankMask(cards: Card[]): number {
  let m = 0;
  for (const c of cards) m |= 1 << RANK_NUM[c.rank];
  return m;
}

export function openEnded(hole: Card[], board: Card[]): boolean {
  const all = rankMask([...hole, ...board]);
  const there = rankMask(board);
  // Already a straight: not a draw
  for (let top = 12; top >= 4; top--) {
    const run = 0b11111 << (top - 4);
    if ((all & run) === run) return false;
  }
  // Four in a row that can be completed at either end. 2-3-4-5 counts (an ace or a six
  // makes it); J-Q-K-A and A-2-3-4 don't, since only one card completes them.
  for (let low = 0; low <= 8; low++) {
    const run = 0b1111 << low;
    // Four in a row already on the board gives everyone the same straight
    if ((all & run) === run && (there & run) !== run) return true;
  }
  return false;
}
