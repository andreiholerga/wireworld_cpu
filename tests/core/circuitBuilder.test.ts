import { describe, expect, it } from 'vitest';
import { CellState, type CellStateValue } from '../../src/core/cellState.ts';
import { CircuitBuilder } from '../../src/core/circuitBuilder.ts';
import { Grid } from '../../src/core/grid.ts';
import { stepGrid } from '../../src/core/simulator.ts';

describe('core/circuitBuilder', () => {
  it('supports basic cell access, pulse injection, and fromGrid initialization', () => {
    const builder = new CircuitBuilder(6, 4);
    expect(builder.width).toBe(6);
    expect(builder.height).toBe(4);

    builder.drawSegment(0, 1, 5, 1).injectPulse(1, 1, 0, 1);
    expect(builder.getCell(0, 1)).toBe(CellState.ElectronTail);
    expect(builder.getCell(1, 1)).toBe(CellState.ElectronHead);
    expect(builder.getCell(2, 1)).toBe(CellState.Conductor);

    builder.setCell(4, 3, CellState.Conductor);
    expect(builder.getCell(4, 3)).toBe(CellState.Conductor);

    expect(() => builder.injectPulse(2, 1, 1)).toThrow(/tailX and tailY/i);
    expect(() => builder.injectPulse(2, 1, undefined, 1)).toThrow(/tailX and tailY/i);
    expect(() => builder.setCell(9, 0, CellState.Conductor)).toThrow(RangeError);
    expect(() => builder.setCell(0, 0, 5 as CellStateValue)).toThrow(RangeError);

    const cloned = CircuitBuilder.fromGrid(builder.buildGrid());
    expect(cloned.buildGrid().equals(builder.buildGrid())).toBe(true);
  });

  it('stamps ASCII and Grid patterns with opaque or transparent Empty cells', () => {
    const builder = new CircuitBuilder(8, 5);
    builder.drawSegment(0, 1, 7, 1);

    // Stamp with transparentEmpty = true so `.` does not erase existing copper at (2, 1)
    builder.stampAscii('.#.\n###', 1, 0, { transparentEmpty: true });
    expect(builder.getCell(1, 1)).toBe(CellState.Conductor);
    expect(builder.getCell(1, 0)).toBe(CellState.Empty);
    expect(builder.getCell(2, 0)).toBe(CellState.Conductor);
    expect(builder.getCell(3, 1)).toBe(CellState.Conductor);

    // Stamp opaque (default) overwrites destination with Empty
    const stamp = Grid.fromCells(2, 1, [CellState.Empty, CellState.ElectronHead]);
    builder.stampGrid(stamp, 1, 1);
    expect(builder.getCell(1, 1)).toBe(CellState.Empty);
    expect(builder.getCell(2, 1)).toBe(CellState.ElectronHead);

    expect(() => builder.stampGrid(stamp, 1.5, 0)).toThrow(RangeError);
    expect(() => builder.stampGrid(stamp, -1, 0)).toThrow(RangeError);
    expect(() => builder.stampGrid(stamp, 7, 0)).toThrow(RangeError);
    expect(() => builder.stampGrid(stamp, 0, 5)).toThrow(RangeError);
  });

  it('routes straight, diagonal, L-shaped, and Manhattan polyline wires with validation', () => {
    const builder = new CircuitBuilder(7, 7);
    builder.routeWire(0, 0, 3, 2, 'xy');
    // Horizontal leg (0..3, 0), vertical leg (3, 0..2)
    expect(builder.getCell(2, 0)).toBe(CellState.Conductor);
    expect(builder.getCell(3, 1)).toBe(CellState.Conductor);
    expect(builder.getCell(0, 2)).toBe(CellState.Empty);

    builder.routeWire(0, 6, 2, 4, 'yx');
    // Vertical leg (0, 6..4), horizontal leg (0..2, 4)
    expect(builder.getCell(0, 5)).toBe(CellState.Conductor);
    expect(builder.getCell(1, 4)).toBe(CellState.Conductor);

    // 45-degree diagonal segment
    builder.drawSegment(4, 4, 6, 6);
    expect(builder.getCell(5, 5)).toBe(CellState.Conductor);

    // Manhattan polyline
    builder.routeManhattan([
      { x: 4, y: 0 },
      { x: 6, y: 1 },
      { x: 6, y: 3 },
    ]);
    expect(builder.getCell(5, 0)).toBe(CellState.Conductor);
    expect(builder.getCell(6, 2)).toBe(CellState.Conductor);

    expect(() => builder.drawSegment(0, 0, 2, 1)).toThrow(/horizontal, vertical, or 45-degree/i);
    expect(() => builder.routeManhattan([{ x: 0, y: 0 }])).toThrow(/at least 2/i);
  });

  it('manages named signal probes, module regions, and immutable build snapshots', () => {
    const builder = new CircuitBuilder(10, 4);
    builder
      .drawSegment(0, 1, 5, 1)
      .injectPulse(1, 1, 0, 1)
      .addProbe('CLK_IN', 1, 1, 'input')
      .addProbe('WIRE_OUT', 3, 1, 'output')
      .addRegion('CLOCK', 0, 0, 6, 3);

    expect(builder.hasProbe('CLK_IN')).toBe(true);
    expect(builder.hasProbe('MISSING')).toBe(false);
    expect(builder.getProbe('WIRE_OUT')).toEqual({
      name: 'WIRE_OUT',
      x: 3,
      y: 1,
      direction: 'output',
    });
    expect(builder.listProbes().map((p) => p.name)).toEqual(['CLK_IN', 'WIRE_OUT']);
    expect(builder.listRegions()).toEqual([
      { name: 'CLOCK', x: 0, y: 0, width: 6, height: 3 },
    ]);

    const built = builder.build();
    // Subsequent edits to builder do not mutate built.grid
    builder.setCell(9, 3, CellState.ElectronHead);
    expect(built.grid.get(9, 3)).toBe(CellState.Empty);

    const ticked = stepGrid(built.grid, 2);
    expect(builder.readProbe(ticked, 'WIRE_OUT')).toBe(CellState.ElectronHead);

    expect(() => builder.addProbe('   ', 0, 0)).toThrow(/cannot be empty/i);
    expect(() => builder.addProbe('CLK_IN', 2, 2)).toThrow(/Duplicate probe/i);
    expect(() => builder.getProbe('NOPE')).toThrow(/Unknown signal probe/i);
    expect(() => builder.addProbe('BAD_POS', 99, 0)).toThrow(RangeError);

    expect(() => builder.addRegion('', 0, 0, 1, 1)).toThrow(/cannot be empty/i);
    expect(() => builder.addRegion('CLOCK', 0, 0, 1, 1)).toThrow(/Duplicate module region/i);
    expect(() => builder.addRegion('NON_INT', 0.5, 0, 2, 2)).toThrow(RangeError);
    expect(() => builder.addRegion('OUT_OF_BOUNDS', 8, 0, 3, 2)).toThrow(RangeError);
  });
});
