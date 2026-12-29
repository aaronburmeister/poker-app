import { describe, expect, it } from 'vitest';
import { seatSpots } from '../tableLayout';

describe('seatSpots', () => {
  it.each([2, 3, 6, 9])('puts you at the bottom centre with %i players', n => {
    for (let me = 0; me < n; me++) {
      const { seat } = seatSpots(n, me)[me];
      expect(seat.x).toBeCloseTo(50);
      expect(seat.y).toBeGreaterThan(80);
    }
  });

  it('puts the next player in dealing order on your left (clockwise)', () => {
    const spots = seatSpots(6, 2);
    expect(spots[3].seat.x).toBeLessThan(50);
    expect(spots[3].seat.y).toBeGreaterThan(50);
    expect(spots[1].seat.x).toBeGreaterThan(50);
  });

  it('seats the opponent across the table heads-up', () => {
    const spots = seatSpots(2, 0);
    expect(spots[1].seat.x).toBeCloseTo(50);
    expect(spots[1].seat.y).toBeLessThan(20);
  });

  it('places each bet between its seat and the pot', () => {
    for (const shape of ['wide', 'tall'] as const) {
      for (const { seat, bet } of seatSpots(6, 0, shape)) {
        expect(Math.hypot(bet.x - 50, bet.y - 50)).toBeLessThan(Math.hypot(seat.x - 50, seat.y - 50));
        expect(Math.sign(bet.x - 50 + 1e-9)).toBe(Math.sign(seat.x - 50 + 1e-9));
      }
    }
  });

  it('makes a taller oval for a phone held upright', () => {
    const wide = seatSpots(6, 0, 'wide')[0].seat;
    const tall = seatSpots(6, 0, 'tall')[0].seat;
    expect(tall.y).toBeGreaterThan(wide.y);
  });

  it('copes with a spectator who has no seat', () => {
    expect(seatSpots(4, -1)[0].seat.y).toBeGreaterThan(80);
  });

  it.each([
    ['wide', 1.8, 6], ['wide', 1.8, 9], ['tall', 0.75, 6], ['tall', 0.75, 9], ['tall', 0.6, 7],
  ] as const)('spaces seats evenly on screen (%s, aspect %f, %i players)', (shape, aspect, n) => {
    const spots = seatSpots(n, 0, shape, aspect);
    // Straight-line gaps between neighbours, in on-screen units. Upright tables leave a
    // deliberate gap beside the board, so only neighbours on the same half count there.
    const gaps = spots.flatMap(({ seat }, i) => {
      const next = spots[(i + 1) % n].seat;
      if (shape === 'tall' && Math.sign(seat.y - 50) !== Math.sign(next.y - 50)) return [];
      return [Math.hypot((next.x - seat.x) * aspect, next.y - seat.y)];
    });
    expect(Math.min(...gaps) / Math.max(...gaps)).toBeGreaterThan(0.75); // equal angles score 0.5–0.7 here
  });

  it.each([2, 3, 4, 5, 6])('keeps seats clear of the board on an upright phone (%i players)', n => {
    for (const { seat } of seatSpots(n, 0, 'tall', 0.7)) {
      expect(Math.abs(seat.y - 50)).toBeGreaterThan(17.5);
    }
  });

  it('uses the sides of an upright table once it is crowded', () => {
    const middle = seatSpots(9, 0, 'tall', 0.7).filter(({ seat }) => Math.abs(seat.y - 50) < 18);
    expect(middle.length).toBeGreaterThan(0);
  });

  it.each([7, 8, 9])('keeps every bet off the board (%i players, upright)', n => {
    const board = { hx: 32, top: 41, bottom: 59 };
    for (let me = 0; me < n; me++) {
      for (const { seat, bet } of seatSpots(n, me, 'tall', 0.72, { board, seat: { hx: 12, hy: 8 } })) {
        const onBoard = Math.abs(bet.x - 50) < board.hx && bet.y > board.top && bet.y < board.bottom;
        expect(onBoard).toBe(false);
        // A moved bet goes to the side of the board its seat is on
        if (bet.y === board.top) expect(seat.y).toBeLessThanOrEqual(50);
        if (bet.y === board.bottom) expect(seat.y).toBeGreaterThan(50);
      }
    }
  });

  it('only moves the bets that would land on the board', () => {
    const plain = seatSpots(9, 0, 'tall', 0.72);
    const kept = seatSpots(9, 0, 'tall', 0.72, { board: { hx: 32, top: 41, bottom: 59 }, seat: { hx: 12, hy: 8 } });
    const moved = kept.filter((s, i) => s.bet.y !== plain[i].bet.y);
    expect(moved.length).toBeGreaterThan(0);
    expect(moved.length).toBeLessThan(9);
    kept.forEach((s, i) => expect(s.seat).toEqual(plain[i].seat));
  });

  it('keeps a bet off its own seat, and off a board that sits above the middle', () => {
    // A 786×590 desktop table: a narrow window, with the pot under the board
    const limits = { board: { hx: 24, top: 38, bottom: 56 }, seat: { hx: 10, hy: 15 } };
    for (let n = 2; n <= 9; n++) {
      for (const { seat, bet } of seatSpots(n, 0, 'wide', 1.33, limits)) {
        const onSeat = Math.abs(bet.x - seat.x) < limits.seat.hx - 1e-9 && Math.abs(bet.y - seat.y) < limits.seat.hy - 1e-9;
        const onBoard = Math.abs(bet.x - 50) < limits.board.hx && bet.y > limits.board.top && bet.y < limits.board.bottom;
        expect({ n, onSeat, onBoard }).toEqual({ n, onSeat: false, onBoard: false });
      }
    }
  });

  it('splits the difference when a bet has no room between its seat and the board', () => {
    const limits = { board: { hx: 24, top: 30, bottom: 60 }, seat: { hx: 10, hy: 22 } };
    const { seat, bet } = seatSpots(2, 0, 'wide', 1.8, limits)[1];
    expect(bet.y).toBeCloseTo((seat.y + 22 + 30) / 2);
  });

  it.each([4, 5, 6, 7, 8, 9])('spreads seats to the edge of a landscape phone (%i players)', n => {
    const xs = seatSpots(n, 0, 'landscape', 1.33).map(s => s.seat.x);
    expect(Math.min(...xs)).toBeCloseTo(8, 0);
    expect(Math.max(...xs)).toBeCloseTo(92, 0);
  });

  it('never seats anyone off the side of a landscape phone', () => {
    for (let n = 2; n <= 9; n++) {
      for (const { seat } of seatSpots(n, 0, 'landscape', 1.33)) {
        expect(seat.x).toBeGreaterThan(7.5);
        expect(seat.x).toBeLessThan(92.5);
      }
    }
  });

  it('pulls bets further toward the pot on a landscape phone', () => {
    const near = seatSpots(2, 0, 'wide')[1];
    const far = seatSpots(2, 0, 'landscape')[1];
    expect(far.bet.y).toBeGreaterThan(near.bet.y); // the top seat's bet comes further down
    expect(far.bet.y).toBeLessThan(50);
  });
});
