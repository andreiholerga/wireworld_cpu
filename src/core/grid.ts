import { CellState, type CellStateValue, assertValidCellState } from './cellState.ts';

/**
 * Maximum permitted width or height (in cells) for a bounded Wireworld {@link Grid}.
 */
export const MAX_GRID_DIMENSION = 4096;

/**
 * Per-state population counts across a {@link Grid}.
 */
export interface CellStateCounts {
  readonly empty: number;
  readonly conductor: number;
  readonly electronHead: number;
  readonly electronTail: number;
}

/**
 * Validates a grid dimension (`width` or `height`) as an integer within `[1, MAX_GRID_DIMENSION]`.
 *
 * @param value - Candidate dimension value.
 * @param axis - Dimension label (`"width"` or `"height"`).
 * @returns The validated dimension integer.
 * @throws `RangeError` When `value` is non-integer, below `1`, or above {@link MAX_GRID_DIMENSION}.
 */
function assertValidDimension(value: number, axis: 'width' | 'height'): number {
  if (!Number.isInteger(value) || value < 1 || value > MAX_GRID_DIMENSION) {
    throw new RangeError(
      `Invalid grid ${axis}: expected integer in [1, ${MAX_GRID_DIMENSION}], got ${String(value)}.`,
    );
  }
  return value;
}

/**
 * Bounded 2D cellular automaton grid for Wireworld simulations.
 *
 * Stores cell states in a contiguous row-major `Uint8Array` for cache-friendly
 * stepping while enforcing strict dimension, coordinate, and cell-state validation.
 */
export class Grid {
  /** Number of columns in the grid (`x` spans `[0, width - 1]`). */
  public readonly width: number;

  /** Number of rows in the grid (`y` spans `[0, height - 1]`). */
  public readonly height: number;

  private readonly cells: Uint8Array;

  /**
   * Creates a bounded Wireworld grid initialized to {@link CellState.Empty}.
   *
   * @param width - Number of columns (`1..MAX_GRID_DIMENSION`).
   * @param height - Number of rows (`1..MAX_GRID_DIMENSION`).
   * @throws `RangeError` When `width` or `height` is invalid.
   */
  public constructor(width: number, height: number) {
    this.width = assertValidDimension(width, 'width');
    this.height = assertValidDimension(height, 'height');
    this.cells = new Uint8Array(this.width * this.height);
  }

  /**
   * Constructs a {@link Grid} from a flat row-major sequence of cell state values.
   *
   * @param width - Number of columns (`1..MAX_GRID_DIMENSION`).
   * @param height - Number of rows (`1..MAX_GRID_DIMENSION`).
   * @param cells - Row-major cell values of length `width * height`.
   * @returns A new validated {@link Grid} instance.
   * @throws `RangeError` When dimensions, length, or any cell state is invalid.
   */
  public static fromCells(width: number, height: number, cells: ArrayLike<number>): Grid {
    const grid = new Grid(width, height);
    if (cells.length !== grid.size) {
      throw new RangeError(
        `Invalid cell buffer length: expected ${grid.size} cells for ${width}x${height} grid, got ${cells.length}.`,
      );
    }
    for (let i = 0; i < cells.length; i += 1) {
      grid.cells[i] = assertValidCellState(cells[i], `cells[${i}]`);
    }
    return grid;
  }

  /**
   * Total number of cells (`width * height`).
   */
  public get size(): number {
    return this.cells.length;
  }

  /**
   * Checks whether `(x, y)` is an integer coordinate inside the grid bounds.
   *
   * @param x - Horizontal column index.
   * @param y - Vertical row index.
   * @returns `true` if `x` and `y` are integers with `0 <= x < width` and `0 <= y < height`.
   */
  public inBounds(x: number, y: number): boolean {
    return (
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      x >= 0 &&
      x < this.width &&
      y >= 0 &&
      y < this.height
    );
  }

  /**
   * Converts validated `(x, y)` coordinates into a flat row-major cell index.
   *
   * @param x - Horizontal column index.
   * @param y - Vertical row index.
   * @returns Flat index `y * width + x`.
   * @throws `RangeError` When `(x, y)` is non-integer or out of bounds.
   */
  public indexOf(x: number, y: number): number {
    if (!this.inBounds(x, y)) {
      throw new RangeError(
        `Coordinates (${String(x)}, ${String(y)}) are out of bounds for ${this.width}x${this.height} grid.`,
      );
    }
    return y * this.width + x;
  }

  /**
   * Reads the cell state at `(x, y)`.
   *
   * @param x - Horizontal column index.
   * @param y - Vertical row index.
   * @returns The {@link CellStateValue} at `(x, y)`.
   * @throws `RangeError` When `(x, y)` is out of bounds.
   */
  public get(x: number, y: number): CellStateValue {
    return this.cells[this.indexOf(x, y)] as CellStateValue;
  }

  /**
   * Writes a validated cell state at `(x, y)`.
   *
   * @param x - Horizontal column index.
   * @param y - Vertical row index.
   * @param state - New {@link CellStateValue} to assign.
   * @throws `RangeError` When `(x, y)` is out of bounds or `state` is invalid.
   */
  public set(x: number, y: number, state: CellStateValue): void {
    const index = this.indexOf(x, y);
    this.cells[index] = assertValidCellState(state);
  }

  /**
   * Fills every cell in the grid with the specified state.
   *
   * @param state - Validated {@link CellStateValue} to write across all cells.
   * @throws `RangeError` When `state` is invalid.
   */
  public fill(state: CellStateValue): void {
    this.cells.fill(assertValidCellState(state));
  }

  /**
   * Resets every cell in the grid to {@link CellState.Empty}.
   */
  public clear(): void {
    this.cells.fill(CellState.Empty);
  }

  /**
   * Creates an independent deep copy of this grid.
   *
   * @returns A new {@link Grid} with identical dimensions and cell contents.
   */
  public clone(): Grid {
    const copy = new Grid(this.width, this.height);
    copy.cells.set(this.cells);
    return copy;
  }

  /**
   * Copies all cell states from another grid of identical dimensions.
   *
   * @param source - Source {@link Grid} whose contents are copied into this grid.
   * @throws `RangeError` When `source` dimensions do not match this grid.
   */
  public copyFrom(source: Grid): void {
    if (source.width !== this.width || source.height !== this.height) {
      throw new RangeError(
        `Grid dimension mismatch: cannot copy ${source.width}x${source.height} into ${this.width}x${this.height}.`,
      );
    }
    this.cells.set(source.cells);
  }

  /**
   * Compares this grid against another grid for identical dimensions and cell values.
   *
   * @param other - Grid to compare against.
   * @returns `true` if dimensions and every cell match.
   */
  public equals(other: Grid): boolean {
    if (this.width !== other.width || this.height !== other.height) {
      return false;
    }
    for (let i = 0; i < this.cells.length; i += 1) {
      if (this.cells[i] !== other.cells[i]) {
        return false;
      }
    }
    return true;
  }

  /**
   * Counts the number of cells in each Wireworld state.
   *
   * @returns Breakdown of cell counts for all four states.
   */
  public countStates(): CellStateCounts {
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < this.cells.length; i += 1) {
      counts[this.cells[i]] += 1;
    }
    return {
      empty: counts[CellState.Empty],
      conductor: counts[CellState.Conductor],
      electronHead: counts[CellState.ElectronHead],
      electronTail: counts[CellState.ElectronTail],
    };
  }

  /**
   * Returns a defensive copy of the underlying row-major cell buffer.
   *
   * @returns A new `Uint8Array` containing all cell states in row-major order.
   */
  public toUint8Array(): Uint8Array {
    return new Uint8Array(this.cells);
  }

  /**
   * Exposes the internal row-major `Uint8Array` buffer for hot-path engine and renderer loops.
   *
   * Callers reading or writing directly through this buffer are responsible for maintaining
   * valid {@link CellStateValue} entries.
   *
   * @returns The backing `Uint8Array` buffer.
   */
  public rawBuffer(): Uint8Array {
    return this.cells;
  }
}
