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

/** wide: the desktop and landscape oval. tall: a phone held upright. */
export type TableShape = 'wide' | 'tall';

const RADII: Record<TableShape, { rx: number; ry: number }> = {
  wide: { rx: 42, ry: 38 },
  tall: { rx: 38, ry: 41 },
};

/** The felt's width ÷ height, when it hasn't been measured */
export const DEFAULT_ASPECT: Record<TableShape, number> = { wide: 5 / 2.8, tall: 0.75 };

/**
 * No seat sits within this many percent of the table's middle, top to bottom, so seats stay
 * clear of the board: an upright phone table is too narrow for seats beside it. Past six
 * players the rest of the rim is too crowded, so seats use the sides and the board shrinks.
 */
function boardBand(shape: TableShape, playerCount: number): number {
  return shape === 'tall' && playerCount <= 6 ? 18 : 0;
}

/** How far a bet sits from its seat toward the centre */
const BET_PULL = 0.42;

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

/**
 * @param aspect the felt's width ÷ height, so seats are spaced evenly on screen
 */
export function seatSpots(
  playerCount: number,
  myIndex: number,
  shape: TableShape = 'wide',
  aspect: number = DEFAULT_ASPECT[shape],
): SeatSpot[] {
  const { rx, ry } = RADII[shape];
  const offset = myIndex >= 0 ? myIndex : 0;
  const cx = 50, cy = 50;
  // Measure the rim in on-screen proportions: x percent are `aspect` times wider than y percent
  const angles = evenAngles(playerCount, rx * aspect, ry, boardBand(shape, playerCount));

  return Array.from({ length: playerCount }, (_, i) => {
    const angle = angles[(i - offset + playerCount) % playerCount];
    const seat = { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
    const bet = { x: seat.x + (cx - seat.x) * BET_PULL, y: seat.y + (cy - seat.y) * BET_PULL };
    return { seat, bet };
  });
}
