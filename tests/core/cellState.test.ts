import { describe, expect, it } from 'vitest';
import {
  ALL_CELL_STATES,
  CellState,
  assertValidCellState,
  getCellStateName,
  isValidCellState,
} from '../../src/core/cellState.ts';

describe('core/cellState', () => {
  it('accepts all four Wireworld cell states', () => {
    expect(isValidCellState(CellState.Empty)).toBe(true);
    expect(isValidCellState(CellState.Conductor)).toBe(true);
    expect(isValidCellState(CellState.ElectronHead)).toBe(true);
    expect(isValidCellState(CellState.ElectronTail)).toBe(true);
    expect(ALL_CELL_STATES).toEqual([0, 1, 2, 3]);
  });

  it('rejects out-of-range and non-integer cell states', () => {
    expect(isValidCellState(-1)).toBe(false);
    expect(isValidCellState(4)).toBe(false);
    expect(isValidCellState(1.5)).toBe(false);
    expect(isValidCellState(Number.NaN)).toBe(false);
    expect(isValidCellState(Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('asserts valid cell states and throws RangeError otherwise', () => {
    for (const state of ALL_CELL_STATES) {
      expect(assertValidCellState(state)).toBe(state);
    }
    expect(() => assertValidCellState(9, 'custom cell')).toThrow(RangeError);
    expect(() => assertValidCellState(9, 'custom cell')).toThrow(/custom cell/);
  });

  it('returns canonical names and rejects invalid states', () => {
    expect(getCellStateName(CellState.Empty)).toBe('Empty');
    expect(getCellStateName(CellState.Conductor)).toBe('Conductor');
    expect(getCellStateName(CellState.ElectronHead)).toBe('ElectronHead');
    expect(getCellStateName(CellState.ElectronTail)).toBe('ElectronTail');
    expect(() => getCellStateName(99 as 0)).toThrow(RangeError);
  });
});
