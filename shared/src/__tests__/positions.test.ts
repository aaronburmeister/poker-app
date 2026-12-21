import { describe, it, expect } from 'vitest';
import { tablePositions } from '../positions';

describe('tablePositions', () => {
  it.each([
    [2, ['BTN', 'BB']],
    [3, ['BTN', 'SB', 'BB']],
    [4, ['BTN', 'SB', 'BB', 'CO']],
    [5, ['BTN', 'SB', 'BB', 'UTG', 'CO']],
    [6, ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO']],
    [7, ['BTN', 'SB', 'BB', 'UTG', 'LJ', 'HJ', 'CO']],
    [8, ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'LJ', 'HJ', 'CO']],
    [9, ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO']],
  ])('%i players, button in seat 0', (n, expected) => {
    expect(tablePositions(n, 0)).toEqual(expected);
  });

  it('rotates with the button', () => {
    expect(tablePositions(4, 2)).toEqual(['BB', 'CO', 'BTN', 'SB']);
  });

  it('rejects impossible tables', () => {
    expect(() => tablePositions(1, 0)).toThrow();
    expect(() => tablePositions(10, 0)).toThrow();
  });
});
