/**
 * Table positions, named by where a seat sits relative to the button.
 *
 * Full ring (9 players): UTG, UTG+1, UTG+2, LJ, HJ, CO, BTN, SB, BB.
 * With fewer players the early seats drop away first: 6-handed is UTG, HJ, CO, BTN, SB, BB.
 * Heads-up the button also posts the small blind; that seat is labelled BTN.
 */
export type Position = 'UTG' | 'UTG+1' | 'UTG+2' | 'LJ' | 'HJ' | 'CO' | 'BTN' | 'SB' | 'BB';

export type PositionGroup = 'early' | 'middle' | 'late' | 'blinds';

export const POSITION_NAMES: Record<Position, string> = {
  'UTG':   'Under the Gun',
  'UTG+1': 'Under the Gun +1',
  'UTG+2': 'Under the Gun +2',
  'LJ':    'Lojack',
  'HJ':    'Hijack',
  'CO':    'Cutoff',
  'BTN':   'Button',
  'SB':    'Small Blind',
  'BB':    'Big Blind',
};

export const POSITION_GROUP: Record<Position, PositionGroup> = {
  'UTG': 'early', 'UTG+1': 'early', 'UTG+2': 'early',
  'LJ': 'middle', 'HJ': 'middle',
  'CO': 'late', 'BTN': 'late',
  'SB': 'blinds', 'BB': 'blinds',
};

const EARLY_SEATS: Position[] = ['UTG', 'UTG+1', 'UTG+2'];
const SEATS_BEFORE_BUTTON: Position[] = ['LJ', 'HJ', 'CO'];

/**
 * Positions for `seatCount` players dealt into a hand, in seat (clockwise) order,
 * given the index of the button among them.
 */
export function tablePositions(seatCount: number, buttonIndex: number): Position[] {
  if (seatCount < 2) throw new Error('A hand needs at least 2 players');
  if (seatCount > 9) throw new Error('At most 9 players are supported');

  // Names in action order starting from the button
  let fromButton: Position[];
  if (seatCount === 2) {
    fromButton = ['BTN', 'BB'];
  } else {
    // Seats that are neither button nor blinds. The last (up to three) are named back
    // from the button — CO, HJ, LJ; the rest count forward from UTG. 4-handed, the only
    // such seat plays like a cutoff.
    const others = seatCount - 3;
    const late = others === 0 ? [] : SEATS_BEFORE_BUTTON.slice(-Math.min(3, Math.max(1, others - 1)));
    const early = EARLY_SEATS.slice(0, others - late.length);
    fromButton = ['BTN', 'SB', 'BB', ...early, ...late];
  }

  const positions = new Array<Position>(seatCount);
  for (let i = 0; i < seatCount; i++) {
    positions[(buttonIndex + i) % seatCount] = fromButton[i];
  }
  return positions;
}
