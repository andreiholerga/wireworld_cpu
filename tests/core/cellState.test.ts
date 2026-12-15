import { describe, expect, it } from 'vitest';
import { CellState, isValidCellState } from '../../src/core/cellState.ts';

describe('core/cellState', () => {
  it('accepts all four Wireworld cell states', () => {
    expect(isValidCellState(CellState.Empty)).toBe(true);
    expect(isValidCellState(CellState.Conductor)).toBe(true);
    expect(isValidCellState(CellState.ElectronHead)).toBe(true);
    expect(isValidCellState(CellState.ElectronTail)).toBe(true);
  });

  it('rejects out-of-range and non-integer cell states', () => {
    expect(isValidCellState(-1)).toBe(false);
    expect(isValidCellState(4)).toBe(false);
    expect(isValidCellState(1.5)).toBe(false);
    expect(isValidCellState(Number.NaN)).toBe(false);
  });
});
