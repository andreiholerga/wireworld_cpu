import { CellState, type CellStateValue, assertValidCellState } from './cellState.ts';
import { Grid } from './grid.ts';
import { parseAsciiPattern } from './pattern.ts';

/**
 * 2D integer grid coordinate.
 */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * Direction role for a named {@link SignalProbe}.
 */
export type ProbeDirection = 'input' | 'output' | 'internal';

/**
 * Named signal observation point attached to a Wireworld circuit.
 */
export interface SignalProbe {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly direction: ProbeDirection;
}

/**
 * Named rectangular bounding region identifying a functional module on the circuit grid.
 */
export interface ModuleRegion {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Options controlling pattern stamping onto a {@link CircuitBuilder}.
 */
export interface StampOptions {
  /** When `true`, {@link CellState.Empty} cells in the stamp preserve existing destination cells. */
  readonly transparentEmpty?: boolean;
}

/**
 * Axis routing order for L-shaped Manhattan wire segments.
 */
export type WireAxisOrder = 'xy' | 'yx';

/**
 * Immutable circuit product containing the compiled {@link Grid}, probes, and module regions.
 */
export interface BuiltCircuit {
  readonly grid: Grid;
  readonly probes: ReadonlyMap<string, SignalProbe>;
  readonly regions: ReadonlyMap<string, ModuleRegion>;
}

/**
 * Validates that a candidate name is non-empty after trimming.
 */
function assertNonEmptyName(name: string, kind: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new Error(`${kind} name cannot be empty.`);
  }
  return trimmed;
}

/**
 * Declarative builder for composing Wireworld subcircuits, routing copper wires,
 * stamping ASCII/grid modules, and attaching named signal probes and module regions.
 */
export class CircuitBuilder {
  private readonly grid: Grid;
  private readonly probes = new Map<string, SignalProbe>();
  private readonly regions = new Map<string, ModuleRegion>();

  /**
   * Creates an empty circuit canvas of size `width x height`.
   *
   * @param width - Canvas width in cells.
   * @param height - Canvas height in cells.
   * @throws `RangeError` When `width` or `height` is invalid.
   */
  public constructor(width: number, height: number) {
    this.grid = new Grid(width, height);
  }

  /**
   * Creates a {@link CircuitBuilder} initialized from a deep copy of `grid`.
   *
   * @param grid - Existing grid to copy.
   * @returns A new {@link CircuitBuilder}.
   */
  public static fromGrid(grid: Grid): CircuitBuilder {
    const builder = new CircuitBuilder(grid.width, grid.height);
    builder.grid.copyFrom(grid);
    return builder;
  }

  /** Canvas width in cells. */
  public get width(): number {
    return this.grid.width;
  }

  /** Canvas height in cells. */
  public get height(): number {
    return this.grid.height;
  }

  /**
   * Reads the cell state at `(x, y)`.
   *
   * @param x - Column index.
   * @param y - Row index.
   * @returns Cell state at `(x, y)`.
   * @throws `RangeError` When `(x, y)` is out of bounds.
   */
  public getCell(x: number, y: number): CellStateValue {
    return this.grid.get(x, y);
  }

  /**
   * Sets a single cell state at `(x, y)`.
   *
   * @param x - Column index.
   * @param y - Row index.
   * @param state - Wireworld cell state.
   * @returns `this` for fluent chaining.
   * @throws `RangeError` When `(x, y)` is out of bounds or `state` is invalid.
   */
  public setCell(x: number, y: number, state: CellStateValue): this {
    this.grid.set(x, y, state);
    return this;
  }

  /**
   * Places an electron head at `(headX, headY)` and an optional electron tail at `(tailX, tailY)`.
   *
   * @param headX - Electron head column.
   * @param headY - Electron head row.
   * @param tailX - Optional electron tail column.
   * @param tailY - Optional electron tail row.
   * @returns `this` for fluent chaining.
   * @throws `RangeError` When any coordinate is out of bounds.
   */
  public injectPulse(headX: number, headY: number, tailX?: number, tailY?: number): this {
    this.grid.set(headX, headY, CellState.ElectronHead);
    if (tailX !== undefined || tailY !== undefined) {
      if (tailX === undefined || tailY === undefined) {
        throw new Error('Both tailX and tailY must be provided together.');
      }
      this.grid.set(tailX, tailY, CellState.ElectronTail);
    }
    return this;
  }

  /**
   * Stamps a {@link Grid} module onto this circuit at top-left offset `(offsetX, offsetY)`.
   *
   * @param pattern - Source grid to stamp.
   * @param offsetX - Destination top-left column.
   * @param offsetY - Destination top-left row.
   * @param options - Optional stamping flags.
   * @returns `this` for fluent chaining.
   * @throws `RangeError` When offsets are non-integers or the stamped rectangle exceeds bounds.
   */
  public stampGrid(
    pattern: Grid,
    offsetX: number,
    offsetY: number,
    options: StampOptions = {},
  ): this {
    if (!Number.isInteger(offsetX) || !Number.isInteger(offsetY)) {
      throw new RangeError(
        `Stamp offset (${String(offsetX)}, ${String(offsetY)}) must consist of integers.`,
      );
    }
    if (
      offsetX < 0 ||
      offsetY < 0 ||
      offsetX + pattern.width > this.width ||
      offsetY + pattern.height > this.height
    ) {
      throw new RangeError(
        `Stamp of size ${pattern.width}x${pattern.height} at (${offsetX}, ${offsetY}) exceeds ${this.width}x${this.height} bounds.`,
      );
    }

    const transparentEmpty = options.transparentEmpty === true;
    const src = pattern.rawBuffer();
    const dst = this.grid.rawBuffer();
    const pWidth = pattern.width;
    const pHeight = pattern.height;
    const dstWidth = this.width;

    if (!transparentEmpty) {
      for (let y = 0; y < pHeight; y += 1) {
        const srcRow = y * pWidth;
        const dstRow = (offsetY + y) * dstWidth + offsetX;
        dst.set(src.subarray(srcRow, srcRow + pWidth), dstRow);
      }
      return this;
    }

    for (let y = 0; y < pHeight; y += 1) {
      const srcRow = y * pWidth;
      const dstRow = (offsetY + y) * dstWidth + offsetX;
      for (let x = 0; x < pWidth; x += 1) {
        const state = src[srcRow + x];
        if (state !== CellState.Empty) {
          dst[dstRow + x] = state;
        }
      }
    }

    return this;
  }

  /**
   * Parses an ASCII Wireworld pattern and stamps it at `(offsetX, offsetY)`.
   *
   * @param ascii - Multi-line ASCII Wireworld snippet.
   * @param offsetX - Destination top-left column.
   * @param offsetY - Destination top-left row.
   * @param options - Optional stamping flags.
   * @returns `this` for fluent chaining.
   * @throws `Error` When `ascii` is malformed.
   * @throws `RangeError` When offsets or stamped region exceed bounds.
   */
  public stampAscii(
    ascii: string,
    offsetX: number,
    offsetY: number,
    options: StampOptions = {},
  ): this {
    return this.stampGrid(parseAsciiPattern(ascii), offsetX, offsetY, options);
  }

  /**
   * Draws an orthogonal or 45-degree diagonal wire segment from `(x1, y1)` to `(x2, y2)` inclusive.
   *
   * @param x1 - Start column.
   * @param y1 - Start row.
   * @param x2 - End column.
   * @param y2 - End row.
   * @param state - Cell state to paint (defaults to {@link CellState.Conductor}).
   * @returns `this` for fluent chaining.
   * @throws `RangeError` When endpoints are out of bounds or `state` is invalid.
   * @throws `Error` When the segment is neither orthogonal nor 45-degree diagonal.
   */
  public drawSegment(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    state: CellStateValue = CellState.Conductor,
  ): this {
    this.grid.indexOf(x1, y1);
    this.grid.indexOf(x2, y2);
    const validatedState = assertValidCellState(state);

    const dx = x2 - x1;
    const dy = y2 - y1;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (dx !== 0 && dy !== 0 && absDx !== absDy) {
      throw new Error(
        `Segment (${x1}, ${y1}) -> (${x2}, ${y2}) must be horizontal, vertical, or 45-degree diagonal.`,
      );
    }

    const steps = Math.max(absDx, absDy);
    const stepX = Math.sign(dx);
    const stepY = Math.sign(dy);

    for (let i = 0; i <= steps; i += 1) {
      this.grid.set(x1 + i * stepX, y1 + i * stepY, validatedState);
    }

    return this;
  }

  /**
   * Routes an L-shaped orthogonal wire between `(fromX, fromY)` and `(toX, toY)`.
   *
   * @param fromX - Start column.
   * @param fromY - Start row.
   * @param toX - End column.
   * @param toY - End row.
   * @param order - `'xy'` routes horizontal then vertical; `'yx'` routes vertical then horizontal.
   * @param state - Cell state to paint (defaults to {@link CellState.Conductor}).
   * @returns `this` for fluent chaining.
   * @throws `RangeError` When endpoints are out of bounds or `state` is invalid.
   */
  public routeWire(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    order: WireAxisOrder = 'xy',
    state: CellStateValue = CellState.Conductor,
  ): this {
    if (order === 'xy') {
      this.drawSegment(fromX, fromY, toX, fromY, state);
      this.drawSegment(toX, fromY, toX, toY, state);
    } else {
      this.drawSegment(fromX, fromY, fromX, toY, state);
      this.drawSegment(fromX, toY, toX, toY, state);
    }
    return this;
  }

  /**
   * Routes a multi-point Manhattan wire path connecting consecutive waypoints.
   *
   * @param points - Ordered sequence of at least two waypoints.
   * @param order - Axis order applied to each leg (`'xy'` or `'yx'`).
   * @param state - Cell state to paint (defaults to {@link CellState.Conductor}).
   * @returns `this` for fluent chaining.
   * @throws `Error` When fewer than two waypoints are supplied.
   * @throws `RangeError` When any waypoint is out of bounds or `state` is invalid.
   */
  public routeManhattan(
    points: readonly Point[],
    order: WireAxisOrder = 'xy',
    state: CellStateValue = CellState.Conductor,
  ): this {
    if (points.length < 2) {
      throw new Error('routeManhattan requires at least 2 waypoints.');
    }
    for (let i = 0; i < points.length - 1; i += 1) {
      const start = points[i];
      const end = points[i + 1];
      this.routeWire(start.x, start.y, end.x, end.y, order, state);
    }
    return this;
  }

  /**
   * Registers a named signal probe at `(x, y)`.
   *
   * @param name - Unique non-empty probe identifier.
   * @param x - Probe column coordinate.
   * @param y - Probe row coordinate.
   * @param direction - Signal direction role (`'input' | 'output' | 'internal'`).
   * @returns `this` for fluent chaining.
   * @throws `Error` When `name` is empty or already registered.
   * @throws `RangeError` When `(x, y)` is out of bounds.
   */
  public addProbe(
    name: string,
    x: number,
    y: number,
    direction: ProbeDirection = 'internal',
  ): this {
    const cleanName = assertNonEmptyName(name, 'Probe');
    if (this.probes.has(cleanName)) {
      throw new Error(`Duplicate probe name "${cleanName}".`);
    }
    this.grid.indexOf(x, y);
    this.probes.set(cleanName, { name: cleanName, x, y, direction });
    return this;
  }

  /**
   * Checks whether a probe named `name` is registered.
   */
  public hasProbe(name: string): boolean {
    return this.probes.has(name);
  }

  /**
   * Retrieves metadata for a registered signal probe.
   *
   * @param name - Probe identifier.
   * @returns Registered {@link SignalProbe}.
   * @throws `Error` When no probe with `name` exists.
   */
  public getProbe(name: string): SignalProbe {
    const probe = this.probes.get(name);
    if (!probe) {
      throw new Error(`Unknown signal probe "${name}".`);
    }
    return probe;
  }

  /**
   * Lists all registered signal probes in insertion order.
   */
  public listProbes(): readonly SignalProbe[] {
    return Array.from(this.probes.values());
  }

  /**
   * Reads the current {@link CellStateValue} at a named probe's coordinates in `targetGrid`.
   *
   * @param targetGrid - Grid (usually from a simulator tick) to sample.
   * @param name - Probe identifier.
   * @returns Cell state at the probe location.
   * @throws `Error` When `name` is unknown.
   * @throws `RangeError` When probe coordinates exceed `targetGrid` dimensions.
   */
  public readProbe(targetGrid: Grid, name: string): CellStateValue {
    const probe = this.getProbe(name);
    return targetGrid.get(probe.x, probe.y);
  }

  /**
   * Registers a named rectangular module region on the circuit canvas.
   *
   * @param name - Unique non-empty module identifier.
   * @param x - Top-left column.
   * @param y - Top-left row.
   * @param width - Region width (`>= 1`).
   * @param height - Region height (`>= 1`).
   * @returns `this` for fluent chaining.
   * @throws `Error` When `name` is empty or duplicated.
   * @throws `RangeError` When region coordinates or dimensions are invalid or exceed grid bounds.
   */
  public addRegion(
    name: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ): this {
    const cleanName = assertNonEmptyName(name, 'Region');
    if (this.regions.has(cleanName)) {
      throw new Error(`Duplicate module region "${cleanName}".`);
    }
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(width) || !Number.isInteger(height)) {
      throw new RangeError('Module region coordinates and dimensions must be integers.');
    }
    if (width < 1 || height < 1 || x < 0 || y < 0 || x + width > this.width || y + height > this.height) {
      throw new RangeError(
        `Module region "${cleanName}" (${x}, ${y}, ${width}x${height}) is out of ${this.width}x${this.height} bounds.`,
      );
    }
    this.regions.set(cleanName, { name: cleanName, x, y, width, height });
    return this;
  }

  /**
   * Lists all registered module regions in insertion order.
   */
  public listRegions(): readonly ModuleRegion[] {
    return Array.from(this.regions.values());
  }

  /**
   * Returns an independent {@link Grid} snapshot of the constructed circuit.
   */
  public buildGrid(): Grid {
    return this.grid.clone();
  }

  /**
   * Finalizes and returns an immutable {@link BuiltCircuit} with cloned grid, probes, and regions.
   */
  public build(): BuiltCircuit {
    return {
      grid: this.grid.clone(),
      probes: new Map(this.probes),
      regions: new Map(this.regions),
    };
  }
}
