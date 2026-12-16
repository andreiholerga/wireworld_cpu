import { describe, expect, it } from 'vitest';
import { CellState, type CellStateValue } from '../../src/core/cellState.ts';
import { Grid, MAX_GRID_DIMENSION } from '../../src/core/grid.ts';

describe('core/grid', () => {
  it('constructs an empty bounded grid and validates dimensions', () => {
    const grid = new Grid(4, 3);
    expect(grid.width).toBe(4);
    expect(grid.height).toBe(3);
    expect(grid.size).toBe(12);
    expect(grid.countStates()).toEqual({
      empty: 12,
      conductor: 0,
      electronHead: 0,
      electronTail: 0,
    });

    expect(() => new Grid(0, 3)).toThrow(RangeError);
    expect(() => new Grid(3, 0)).toThrow(RangeError);
    expect(() => new Grid(-2, 3)).toThrow(RangeError);
    expect(() => new Grid(2.5, 3)).toThrow(RangeError);
    expect(() => new Grid(MAX_GRID_DIMENSION + 1, 2)).toThrow(RangeError);
    expect(() => new Grid(2, MAX_GRID_DIMENSION + 1)).toThrow(RangeError);
  });

  it('validates bounds and cell states on get, set, and indexOf', () => {
    const grid = new Grid(3, 2);
    expect(grid.inBounds(0, 0)).toBe(true);
    expect(grid.inBounds(2, 1)).toBe(true);
    expect(grid.inBounds(-1, 0)).toBe(false);
    expect(grid.inBounds(3, 0)).toBe(false);
    expect(grid.inBounds(0, -1)).toBe(false);
    expect(grid.inBounds(0, 2)).toBe(false);
    expect(grid.inBounds(1.2, 0)).toBe(false);
    expect(grid.inBounds(0, 0.5)).toBe(false);

    expect(grid.indexOf(2, 1)).toBe(5);
    expect(() => grid.indexOf(3, 0)).toThrow(RangeError);
    expect(() => grid.get(0, 2)).toThrow(RangeError);
    expect(() => grid.set(-1, 0, CellState.Conductor)).toThrow(RangeError);
    expect(() => grid.set(0, 0, 7 as CellStateValue)).toThrow(RangeError);

    grid.set(1, 0, CellState.Conductor);
    grid.set(2, 0, CellState.ElectronHead);
    grid.set(0, 1, CellState.ElectronTail);
    expect(grid.get(1, 0)).toBe(CellState.Conductor);
    expect(grid.get(2, 0)).toBe(CellState.ElectronHead);
    expect(grid.get(0, 1)).toBe(CellState.ElectronTail);
    expect(grid.get(0, 0)).toBe(CellState.Empty);
  });

  it('builds from row-major cell buffers and rejects length or state mismatches', () => {
    const grid = Grid.fromCells(2, 2, [
      CellState.Empty,
      CellState.Conductor,
      CellState.ElectronHead,
      CellState.ElectronTail,
    ]);
    expect(grid.get(0, 0)).toBe(CellState.Empty);
    expect(grid.get(1, 0)).toBe(CellState.Conductor);
    expect(grid.get(0, 1)).toBe(CellState.ElectronHead);
    expect(grid.get(1, 1)).toBe(CellState.ElectronTail);
    expect(grid.countStates()).toEqual({
      empty: 1,
      conductor: 1,
      electronHead: 1,
      electronTail: 1,
    });

    expect(() => Grid.fromCells(2, 2, [0, 1, 2])).toThrow(RangeError);
    expect(() => Grid.fromCells(2, 2, [0, 1, 2, 4])).toThrow(RangeError);
  });

  it('supports fill, clear, clone, copyFrom, equals, and buffer access', () => {
    const a = new Grid(3, 2);
    a.fill(CellState.Conductor);
    expect(a.countStates().conductor).toBe(6);
    expect(() => a.fill(-1 as CellStateValue)).toThrow(RangeError);

    const cloned = a.clone();
    expect(cloned.equals(a)).toBe(true);

    cloned.set(1, 1, CellState.ElectronHead);
    expect(cloned.equals(a)).toBe(false);
    expect(a.get(1, 1)).toBe(CellState.Conductor);

    const differentSize = new Grid(2, 3);
    expect(a.equals(differentSize)).toBe(false);
    expect(() => a.copyFrom(differentSize)).toThrow(RangeError);

    a.copyFrom(cloned);
    expect(a.equals(cloned)).toBe(true);

    const copyBuf = a.toUint8Array();
    copyBuf[0] = CellState.ElectronTail;
    expect(a.get(0, 0)).toBe(CellState.Conductor);

    expect(a.rawBuffer()[4]).toBe(CellState.ElectronHead);

    a.clear();
    expect(a.countStates().empty).toBe(6);
  });
});
