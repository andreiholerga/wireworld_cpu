import { CellState, assertValidCellState } from './cellState.ts';
import { Grid } from './grid.ts';

/**
 * Maximum number of ticks allowed in a single {@link stepGrid} or {@link WireworldSimulator.step} call.
 */
export const MAX_STEP_COUNT = 1_000_000;

/**
 * Validates that `steps` is a non-negative integer within `[0, MAX_STEP_COUNT]`.
 *
 * @param steps - Tick count candidate.
 * @returns Validated non-negative integer tick count.
 * @throws `RangeError` When `steps` is negative, non-integer, or exceeds {@link MAX_STEP_COUNT}.
 */
function assertValidStepCount(steps: number): number {
  if (!Number.isInteger(steps) || steps < 0 || steps > MAX_STEP_COUNT) {
    throw new RangeError(
      `Invalid step count: expected integer in [0, ${MAX_STEP_COUNT}], got ${String(steps)}.`,
    );
  }
  return steps;
}

/**
 * Counts how many of the 8 Moore neighbors around `(x, y)` are in state {@link CellState.ElectronHead}.
 * Out-of-bounds neighbors are treated as {@link CellState.Empty}.
 *
 * @param grid - Bounded Wireworld grid to inspect.
 * @param x - Horizontal column coordinate.
 * @param y - Vertical row coordinate.
 * @returns Number of adjacent electron heads (`0..8`).
 * @throws `RangeError` When `(x, y)` is outside `grid`.
 */
export function countElectronHeadNeighbors(grid: Grid, x: number, y: number): number {
  grid.indexOf(x, y);
  const { width, height } = grid;
  const cells = grid.rawBuffer();
  let count = 0;

  for (let dy = -1; dy <= 1; dy += 1) {
    const ny = y + dy;
    if (ny < 0 || ny >= height) {
      continue;
    }
    const rowOffset = ny * width;
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) {
        continue;
      }
      const nx = x + dx;
      if (nx >= 0 && nx < width && cells[rowOffset + nx] === CellState.ElectronHead) {
        count += 1;
      }
    }
  }

  return count;
}

/**
 * Advances one Wireworld generation from `source` into a distinct `target` buffer.
 *
 * Wireworld transition rules:
 * - {@link CellState.Empty} -> {@link CellState.Empty}
 * - {@link CellState.ElectronHead} -> {@link CellState.ElectronTail}
 * - {@link CellState.ElectronTail} -> {@link CellState.Conductor}
 * - {@link CellState.Conductor} -> {@link CellState.ElectronHead} if 1 or 2 Moore neighbors are
 *   {@link CellState.ElectronHead}, otherwise {@link CellState.Conductor}.
 *
 * @param source - Input grid for generation `t`.
 * @param target - Distinct pre-allocated output grid of identical dimensions for generation `t + 1`.
 * @throws `RangeError` When `source` and `target` dimensions differ or an invalid cell value is encountered.
 * @throws `Error` When `source` and `target` reference the same {@link Grid} instance.
 */
export function stepGridInto(source: Grid, target: Grid): void {
  if (source === target) {
    throw new Error('stepGridInto requires distinct source and target Grid instances.');
  }
  if (source.width !== target.width || source.height !== target.height) {
    throw new RangeError(
      `Grid dimension mismatch: source is ${source.width}x${source.height}, target is ${target.width}x${target.height}.`,
    );
  }

  const { width, height } = source;
  const src = source.rawBuffer();
  const dst = target.rawBuffer();

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = rowOffset + x;
      const state = src[idx];

      if (state === CellState.Empty) {
        dst[idx] = CellState.Empty;
      } else if (state === CellState.ElectronHead) {
        dst[idx] = CellState.ElectronTail;
      } else if (state === CellState.ElectronTail) {
        dst[idx] = CellState.Conductor;
      } else {
        assertValidCellState(state, `grid[${x},${y}]`);
        let heads = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) {
            continue;
          }
          const nRow = ny * width;
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) {
              continue;
            }
            const nx = x + dx;
            if (nx >= 0 && nx < width && src[nRow + nx] === CellState.ElectronHead) {
              heads += 1;
            }
          }
        }
        dst[idx] =
          heads === 1 || heads === 2 ? CellState.ElectronHead : CellState.Conductor;
      }
    }
  }
}

/**
 * Advances `grid` in-place by `steps` generations using exact active-frontier Wireworld propagation.
 *
 * Only `ElectronHead`, `ElectronTail`, and `Conductor` cells adjacent to an `ElectronHead` can
 * change state on any tick, yielding results bit-for-bit identical to {@link stepGridInto}.
 */
function stepGridActiveInPlace(
  grid: Grid,
  steps: number,
  headCounts: Uint8Array,
  candidates: Int32Array,
): void {
  const { width, height } = grid;
  const buf = grid.rawBuffer();

  let heads: number[] = [];
  let tails: number[] = [];

  for (let i = 0; i < buf.length; i += 1) {
    const state = assertValidCellState(buf[i], `grid[${i}]`);
    if (state === CellState.ElectronHead) {
      heads.push(i);
    } else if (state === CellState.ElectronTail) {
      tails.push(i);
    }
  }

  for (let step = 0; step < steps; step += 1) {
    let candLen = 0;
    for (let h = 0; h < heads.length; h += 1) {
      const idx = heads[h];
      const x = idx % width;
      const y = (idx - x) / width;
      const yMin = y > 0 ? y - 1 : 0;
      const yMax = y + 1 < height ? y + 1 : height - 1;
      const xMin = x > 0 ? x - 1 : 0;
      const xMax = x + 1 < width ? x + 1 : width - 1;

      for (let ny = yMin; ny <= yMax; ny += 1) {
        const rowOffset = ny * width;
        for (let nx = xMin; nx <= xMax; nx += 1) {
          if (nx === x && ny === y) {
            continue;
          }
          const nIdx = rowOffset + nx;
          if (buf[nIdx] === CellState.Conductor) {
            if (headCounts[nIdx] === 0) {
              candidates[candLen] = nIdx;
              candLen += 1;
            }
            headCounts[nIdx] += 1;
          }
        }
      }
    }

    const nextHeads: number[] = [];
    for (let t = 0; t < tails.length; t += 1) {
      buf[tails[t]] = CellState.Conductor;
    }
    for (let h = 0; h < heads.length; h += 1) {
      buf[heads[h]] = CellState.ElectronTail;
    }
    for (let c = 0; c < candLen; c += 1) {
      const nIdx = candidates[c];
      const count = headCounts[nIdx];
      headCounts[nIdx] = 0;
      if (count === 1 || count === 2) {
        buf[nIdx] = CellState.ElectronHead;
        nextHeads.push(nIdx);
      }
    }

    tails = heads;
    heads = nextHeads;
  }
}

/**
 * Pure helper that advances a copy of `grid` by `steps` Wireworld generations.
 *
 * @param grid - Initial grid state (not mutated).
 * @param steps - Number of generations to advance (`0..MAX_STEP_COUNT`, defaults to `1`).
 * @returns A new {@link Grid} representing generation `t + steps`.
 * @throws `RangeError` When `steps` is invalid or `grid` contains invalid cell states.
 */
export function stepGrid(grid: Grid, steps = 1): Grid {
  const validatedSteps = assertValidStepCount(steps);
  const next = grid.clone();
  if (validatedSteps === 0) {
    return next;
  }

  const headCounts = new Uint8Array(next.size);
  const candidates = new Int32Array(next.size);
  stepGridActiveInPlace(next, validatedSteps, headCounts, candidates);
  return next;
}

/**
 * Stateful Wireworld simulator for continuous execution and tick tracking.
 */
export class WireworldSimulator {
  private front: Grid;
  private headCounts: Uint8Array;
  private candidates: Int32Array;
  private tickCount = 0;

  /**
   * Creates a simulator initialized with a deep copy of `initialGrid`.
   *
   * @param initialGrid - Starting circuit grid.
   */
  public constructor(initialGrid: Grid) {
    this.front = initialGrid.clone();
    this.headCounts = new Uint8Array(this.front.size);
    this.candidates = new Int32Array(this.front.size);
  }

  /**
   * Current simulation generation count (`0` initially or after {@link reset}).
   */
  public get tick(): number {
    return this.tickCount;
  }

  /**
   * Grid width in cells.
   */
  public get width(): number {
    return this.front.width;
  }

  /**
   * Grid height in cells.
   */
  public get height(): number {
    return this.front.height;
  }

  /**
   * Live read-only reference to the current generation's {@link Grid}.
   */
  public get current(): Grid {
    return this.front;
  }

  /**
   * Returns an independent deep copy of the current generation's {@link Grid}.
   *
   * @returns Cloned {@link Grid}.
   */
  public snapshot(): Grid {
    return this.front.clone();
  }

  /**
   * Advances the simulation by `ticks` generations.
   *
   * @param ticks - Number of steps to run (`0..MAX_STEP_COUNT`, defaults to `1`).
   * @returns Updated total generation count.
   * @throws `RangeError` When `ticks` is invalid.
   */
  public step(ticks = 1): number {
    const validatedTicks = assertValidStepCount(ticks);
    if (validatedTicks > 0) {
      stepGridActiveInPlace(this.front, validatedTicks, this.headCounts, this.candidates);
      this.tickCount += validatedTicks;
    }
    return this.tickCount;
  }

  /**
   * Replaces the simulator state with a deep copy of `newGrid` and resets {@link tick} to `0`.
   *
   * @param newGrid - Replacement circuit grid.
   */
  public reset(newGrid: Grid): void {
    this.front = newGrid.clone();
    this.headCounts = new Uint8Array(this.front.size);
    this.candidates = new Int32Array(this.front.size);
    this.tickCount = 0;
  }
}
