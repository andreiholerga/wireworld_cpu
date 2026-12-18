import { describe, expect, it } from 'vitest';
import { CellState } from '../../src/core/cellState.ts';
import { Grid } from '../../src/core/grid.ts';
import {
  MAX_STEP_COUNT,
  WireworldSimulator,
  countElectronHeadNeighbors,
  stepGrid,
  stepGridInto,
} from '../../src/core/simulator.ts';

describe('core/simulator', () => {
  it('enforces all four Wireworld transition rules and neighbor thresholds (0..4)', () => {
    // 5x3 grid testing:
    // - Empty cell stays Empty
    // - ElectronHead -> ElectronTail -> Conductor
    // - Conductor with 0, 1, 2, 3, and 4 ElectronHead neighbors
    // - Corner conductors testing out-of-bounds neighbor clipping
    const grid = Grid.fromCells(5, 3, [
      // row 0: C(0,0), H(1,0), C(2,0), H(3,0), C(4,0)
      1, 2, 1, 2, 1,
      // row 1: .(0,1), C(1,1), .(2,1), H(3,1), C(4,1)
      0, 1, 0, 2, 1,
      // row 2: C(0,2), .(1,2), H(2,2), C(3,2), C(4,2)
      1, 0, 2, 1, 1,
    ]);

    // Verify countElectronHeadNeighbors on interior and corner cells
    expect(countElectronHeadNeighbors(grid, 0, 0)).toBe(1); // H(1,0)
    expect(countElectronHeadNeighbors(grid, 1, 1)).toBe(2); // H(1,0), H(2,2)
    expect(countElectronHeadNeighbors(grid, 2, 0)).toBe(3); // H(1,0), H(3,0), H(3,1)
    expect(countElectronHeadNeighbors(grid, 2, 1)).toBe(4); // H(1,0), H(3,0), H(3,1), H(2,2)
    expect(countElectronHeadNeighbors(grid, 0, 2)).toBe(0); // no adjacent heads
    expect(countElectronHeadNeighbors(grid, 4, 2)).toBe(1); // H(3,1)
    expect(() => countElectronHeadNeighbors(grid, -1, 0)).toThrow(RangeError);

    const next = stepGrid(grid, 1);

    // Empty stays Empty
    expect(next.get(0, 1)).toBe(CellState.Empty);
    // ElectronHead -> ElectronTail
    expect(next.get(1, 0)).toBe(CellState.ElectronTail);
    expect(next.get(3, 0)).toBe(CellState.ElectronTail);
    expect(next.get(3, 1)).toBe(CellState.ElectronTail);
    expect(next.get(2, 2)).toBe(CellState.ElectronTail);
    // Conductor with 1 head -> ElectronHead
    expect(next.get(0, 0)).toBe(CellState.ElectronHead);
    expect(next.get(4, 0)).toBe(CellState.ElectronHead);
    expect(next.get(4, 2)).toBe(CellState.ElectronHead);
    // Conductor with 2 heads -> ElectronHead
    expect(next.get(1, 1)).toBe(CellState.ElectronHead);
    expect(next.get(3, 2)).toBe(CellState.ElectronHead);
    // Conductor with 3 heads -> stays Conductor
    expect(next.get(2, 0)).toBe(CellState.Conductor);
    // Conductor with 0 heads -> stays Conductor
    expect(next.get(0, 2)).toBe(CellState.Conductor);

    // On tick 2, former ElectronHeads (now Tails) return to Conductor
    const tick2 = stepGrid(next, 1);
    expect(tick2.get(1, 0)).toBe(CellState.Conductor);
    expect(tick2.get(3, 0)).toBe(CellState.Conductor);
  });

  it('does not ignite a conductor surrounded by 3 or more electron heads', () => {
    const grid = Grid.fromCells(3, 3, [
      2, 2, 2,
      0, 1, 0,
      0, 0, 0,
    ]);
    expect(countElectronHeadNeighbors(grid, 1, 1)).toBe(3);
    const next = stepGrid(grid, 1);
    expect(next.get(1, 1)).toBe(CellState.Conductor);
  });

  it('propagates an electron along a copper wire and cycles around a closed loop', () => {
    // Straight horizontal wire of 6 cells: tail at x=0, head at x=1, conductor at x=2..5
    const wire = Grid.fromCells(6, 1, [3, 2, 1, 1, 1, 1]);

    const t1 = stepGrid(wire, 1);
    expect(Array.from(t1.rawBuffer())).toEqual([1, 3, 2, 1, 1, 1]);

    const t3 = stepGrid(wire, 3);
    expect(Array.from(t3.rawBuffer())).toEqual([1, 1, 1, 3, 2, 1]);

    // 5x3 rounded Wireworld ring (8 conductor cells) -> exact period 8
    const loop = Grid.fromCells(5, 3, [
      0, 3, 2, 1, 0,
      1, 0, 0, 0, 1,
      0, 1, 1, 1, 0,
    ]);
    expect(stepGrid(loop, 0).equals(loop)).toBe(true);
    expect(stepGrid(loop, 4).equals(loop)).toBe(false);
    expect(stepGrid(loop, 8).equals(loop)).toBe(true);
  });

  it('validates stepGrid, stepGridInto, and corrupt buffers', () => {
    const a = new Grid(2, 2);
    const b = new Grid(2, 2);
    const wrong = new Grid(3, 2);

    expect(() => stepGrid(a, -1)).toThrow(RangeError);
    expect(() => stepGrid(a, 1.5)).toThrow(RangeError);
    expect(() => stepGrid(a, MAX_STEP_COUNT + 1)).toThrow(RangeError);

    expect(() => stepGridInto(a, a)).toThrow(Error);
    expect(() => stepGridInto(a, wrong)).toThrow(RangeError);

    a.rawBuffer()[0] = 99;
    expect(() => stepGridInto(a, b)).toThrow(RangeError);
    expect(() => stepGrid(a, 1)).toThrow(RangeError);
  });

  it('matches brute-force stepGridInto across multi-tick corner and interior transitions', () => {
    const initial = Grid.fromCells(5, 3, [
      1, 2, 1, 2, 1,
      0, 1, 0, 2, 1,
      1, 0, 2, 1, 1,
    ]);
    let brute = initial.clone();
    let scratch = new Grid(5, 3);
    for (let t = 1; t <= 6; t += 1) {
      stepGridInto(brute, scratch);
      const tmp = brute;
      brute = scratch;
      scratch = tmp;
      expect(stepGrid(initial, t).equals(brute)).toBe(true);
    }
  });

  it('runs stateful WireworldSimulator with step, snapshot, and reset', () => {
    const initial = Grid.fromCells(5, 1, [3, 2, 1, 1, 1]);
    const sim = new WireworldSimulator(initial);

    expect(sim.tick).toBe(0);
    expect(sim.width).toBe(5);
    expect(sim.height).toBe(1);
    expect(sim.current.equals(initial)).toBe(true);

    expect(sim.step(0)).toBe(0);
    expect(sim.step()).toBe(1);
    expect(sim.tick).toBe(1);
    expect(sim.current.get(2, 0)).toBe(CellState.ElectronHead);

    expect(sim.step(2)).toBe(3);
    expect(sim.tick).toBe(3);
    expect(sim.snapshot().get(4, 0)).toBe(CellState.ElectronHead);

    expect(() => sim.step(-1)).toThrow(RangeError);

    const smaller = Grid.fromCells(3, 1, [1, 2, 3]);
    sim.reset(smaller);
    expect(sim.tick).toBe(0);
    expect(sim.width).toBe(3);
    expect(sim.height).toBe(1);
    expect(sim.current.equals(smaller)).toBe(true);
  });
});
