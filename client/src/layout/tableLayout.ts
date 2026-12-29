/**
 * Where each seat and its bet sit on the felt, in percent of the table's width and height.
 *
 * You always sit at the bottom, nearest the action buttons. The other seats follow in
 * dealing order, clockwise as seen from above: the next player is on your left.
 */

export interface Point {
  x: number;
  y: number;
}

export interface SeatSpot {
  seat: Point;
  /** Where the seat's bet chip goes: part of the way from the seat toward the pot */
  bet: Point;
}

/**
 * What bets have to stay clear of, in percent of the table's width and height, with room for
 * a bet chip added.
 */
export interface BetLimits {
  /** The board: half its width, and its top and bottom edges. It isn't always centred: the pot sits below it. */
  board: { hx: number; top: number; bottom: number };
  /** Half the width and height of a player's seat (cards and name box) */
  seat: { hx: number; hy: number };
}

/** wide: the desktop oval. landscape: a phone on its side. tall: a phone held upright. */
export type TableShape = 'wide' | 'landscape' | 'tall';

const RADII: Record<TableShape, { rx: number; ry: number }> = {
  wide: { rx: 42, ry: 38 },
  landscape: { rx: 42, ry: 38 },
  tall: { rx: 38, ry: 41 },
};

/** The felt's width ÷ height, when it hasn't been measured */
export const DEFAULT_ASPECT: Record<TableShape, number> = {
  wide: 5 / 2.8, landscape: 5 / 2.8, tall: 0.75,
};

/**
 * No seat sits within this many percent of the table's middle, top to bottom, so seats stay
 * clear of the board: an upright phone table is too narrow for seats beside it. Past six
 * players the rest of the rim is too crowded, so seats use the sides and the board shrinks.
 */
function boardBand(shape: TableShape, playerCount: number): number {
  return shape === 'tall' && playerCount <= 6 ? 18 : 0;
}

/**
 * How far a bet sits from its seat toward the centre (0–1). A landscape phone's felt is
 * short, so bets sit further from their seats.
 */
const BET_PULL: Record<TableShape, number> = { wide: 0.42, landscape: 0.5, tall: 0.42 };

/** The widest a landscape table may stretch, so two or three players don't leave the screen */
const MAX_STRETCH_RX = 54;

/**
 * A landscape phone is too short to seat players above and below the board's ends, so its
 * seats spread out until the outermost one reaches the oval's edge. With six players the
 * even spacing leaves nobody there, and the board would cover the side players' cards.
 */
function stretchedRx(shape: TableShape, rx: number, angles: number[]): number {
  if (shape !== 'landscape') return rx;
  const reach = Math.max(...angles.map(a => Math.abs(Math.cos(a))));
  return Math.min(MAX_STRETCH_RX, rx / Math.max(reach, 0.01));
}

const SAMPLES = 720;

/**
 * Angles (π/2 is straight down, increasing clockwise on screen) that split the oval's rim
 * into equal lengths, starting from the bottom. Equal angles would bunch seats together
 * where the oval curves tightly, like the top and bottom of an upright phone table.
 * The rim within `band` of the middle doesn't count, so no seat lands there.
 */
function evenAngles(count: number, rx: number, ry: number, band: number): number[] {
  const lengths = [0];
  let prev = { x: 0, y: ry };
  for (let i = 1; i <= SAMPLES; i++) {
    const a = Math.PI / 2 + (2 * Math.PI * i) / SAMPLES;
    const p = { x: rx * Math.cos(a), y: ry * Math.sin(a) };
    const inBand = Math.abs(p.y) < band && Math.abs(prev.y) < band;
    lengths.push(lengths[i - 1] + (inBand ? 0 : Math.hypot(p.x - prev.x, p.y - prev.y)));
    prev = p;
  }
  const total = lengths[SAMPLES];

  const angles: number[] = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const target = (total * k) / count;
    // `<=` skips past the band, where the length doesn't grow
    while (lengths[j + 1] <= target && j < SAMPLES - 1) j++;
    const t = (target - lengths[j]) / (lengths[j + 1] - lengths[j] || 1);
    angles.push(Math.PI / 2 + (2 * Math.PI * (j + t)) / SAMPLES);
  }
  return angles;
}

/** `pull` of the way (0–1) from a seat to the middle of the table */
function toward(seat: Point, pull: number): Point {
  return { x: seat.x + (50 - seat.x) * pull, y: seat.y + (50 - seat.y) * pull };
}

/**
 * Where a bet goes: `pull` of the way to the pot, or further if that's still on the player's
 * own seat. A bet that would land on the board moves to just above it (or below, for a seat
 * below the middle), so chips never cover the cards. Side seats level with the board need this.
 */
function betSpot(seat: Point, pull: number, limits: BetLimits | undefined): Point {
  if (!limits) return toward(seat, pull);
  const { board, seat: box } = limits;
  // How far along the way the bet leaves the seat, through its side or its top or bottom
  const leaves = Math.min(box.hx / Math.abs(50 - seat.x), box.hy / Math.abs(50 - seat.y));
  const bet = toward(seat, Math.min(1, Math.max(pull, leaves)));
  if (Math.abs(bet.x - 50) >= board.hx || bet.y <= board.top || bet.y >= board.bottom) return bet;

  const above = seat.y <= 50;
  const boardEdge = above ? board.top : board.bottom;
  const seatEdge = seat.y + (above ? box.hy : -box.hy);
  const besideSeat = Math.abs(bet.x - seat.x) >= box.hx;
  const fits = besideSeat || (above ? seatEdge <= boardEdge : seatEdge >= boardEdge);
  // Not enough room between the two: split the difference
  return { x: bet.x, y: fits ? boardEdge : (boardEdge + seatEdge) / 2 };
}

/**
 * @param aspect the felt's width ÷ height, so seats are spaced evenly on screen
 * @param limits where the board sits and how big seats are, so bets stay off both (measured; omit if unknown)
 */
export function seatSpots(
  playerCount: number,
  myIndex: number,
  shape: TableShape = 'wide',
  aspect: number = DEFAULT_ASPECT[shape],
  limits?: BetLimits,
): SeatSpot[] {
  const { rx: baseRx, ry } = RADII[shape];
  const betPull = BET_PULL[shape];
  const offset = myIndex >= 0 ? myIndex : 0;
  const cx = 50, cy = 50;
  // Measure the rim in on-screen proportions: x percent are `aspect` times wider than y percent
  const angles = evenAngles(playerCount, baseRx * aspect, ry, boardBand(shape, playerCount));
  const rx = stretchedRx(shape, baseRx, angles);

  return Array.from({ length: playerCount }, (_, i) => {
    const angle = angles[(i - offset + playerCount) % playerCount];
    const seat = { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
    return { seat, bet: betSpot(seat, betPull, limits) };
  });
}
