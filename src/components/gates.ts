import {
  type BuiltCircuit,
  CellState,
  CircuitBuilder,
  type Grid,
  type SignalProbe,
} from '../core/index.ts';

/**
 * Valid conduction directions for a Wireworld {@link createDiode} component.
 */
export type DiodeDirection = 'right' | 'left';

/**
 * Compiled Wireworld component circuit with typed input/output probe metadata and signal latency.
 */
export interface GateCircuit extends BuiltCircuit {
  /** Component kind identifier (e.g., `'clock'`, `'diode'`, `'or'`, `'not'`). */
  readonly kind: 'clock' | 'diode' | 'or' | 'not';
  /** Ordered list of input probe names (`[]` for clock generator). */
  readonly inputNames: readonly string[];
  /** Output probe name. */
  readonly outputName: string;
  /** Propagation delay in CA ticks from input injection to output probe observation. */
  readonly latencyTicks: number;
}

/**
 * Minimum and maximum even periods supported by {@link createClockGenerator}.
 */
export const MIN_CLOCK_PERIOD = 6;
export const MAX_CLOCK_PERIOD = 64;

/**
 * Reads whether an electron head is currently present at a named probe.
 *
 * @param grid - Simulated Wireworld grid.
 * @param probe - Signal probe to inspect.
 * @returns `true` if the cell at `probe` is {@link CellState.ElectronHead}.
 */
export function isProbeHigh(grid: Grid, probe: SignalProbe): boolean {
  return grid.get(probe.x, probe.y) === CellState.ElectronHead;
}

/**
 * Builds a genuine Wireworld closed-loop clock generator that emits an electron pulse
 * along its output tap every `period` ticks.
 *
 * @param period - Even integer clock period in `[6, 64]` (defaults to `8`).
 * @param outputLength - Length of the output tap wire in `[2, 32]` (defaults to `4`).
 * @returns Compiled {@link GateCircuit} with an `OUT` probe at the end of the output tap.
 * @throws `RangeError` When `period` is not an even integer in `[6, 64]` or `outputLength` is out of `[2, 32]`.
 */
export function createClockGenerator(period = 8, outputLength = 4): GateCircuit {
  if (
    !Number.isInteger(period) ||
    period < MIN_CLOCK_PERIOD ||
    period > MAX_CLOCK_PERIOD ||
    period % 2 !== 0
  ) {
    throw new RangeError(
      `Clock period must be an even integer in [${MIN_CLOCK_PERIOD}, ${MAX_CLOCK_PERIOD}], got ${String(period)}.`,
    );
  }
  if (!Number.isInteger(outputLength) || outputLength < 2 || outputLength > 32) {
    throw new RangeError(
      `Clock outputLength must be an integer in [2, 32], got ${String(outputLength)}.`,
    );
  }

  // Loop horizontal interior segment length L = period / 2 - 1 so total ring cells = 2L + 2 = period.
  const straightLen = period / 2 - 1;
  const joinX = straightLen + 1;
  const outX = joinX + outputLength;
  const width = outX + 1;
  const height = 3;

  const builder = new CircuitBuilder(width, height);
  // Top bar (1..straightLen, 0), bottom bar (1..straightLen, 2), left/right caps (0, 1) and (joinX, 1)
  builder
    .drawSegment(1, 0, straightLen, 0)
    .drawSegment(1, 2, straightLen, 2)
    .setCell(0, 1, CellState.Conductor)
    .drawSegment(joinX, 1, outX, 1)
    .injectPulse(2, 0, 1, 0)
    .addProbe('OUT', outX, 1, 'output')
    .addRegion('CLOCK', 0, 0, width, height);

  const built = builder.build();
  // Head starts at x=2 on row 0; reaches joinX at (straightLen - 2 + 1) ticks, then travels outputLength cells.
  const latencyTicks = straightLen - 1 + outputLength;

  return {
    ...built,
    kind: 'clock',
    inputNames: [],
    outputName: 'OUT',
    latencyTicks,
  };
}

/**
 * Builds a unidirectional Wireworld diode allowing electrons to pass in `direction`
 * while annihilating electrons traveling in the opposite direction via the 3-head rule.
 *
 * @param direction - Allowed conduction direction (`'right'` or `'left'`, defaults to `'right'`).
 * @returns Compiled {@link GateCircuit} with `IN` and `OUT` probes on opposite ends.
 * @throws `Error` When `direction` is neither `'right'` nor `'left'`.
 */
export function createDiode(direction: DiodeDirection = 'right'): GateCircuit {
  if (direction !== 'right' && direction !== 'left') {
    throw new Error(`Invalid diode direction "${String(direction)}": expected "right" or "left".`);
  }

  const pattern =
    direction === 'right'
      ? ['....##....', '#####.####', '....##....'].join('\n')
      : ['....##....', '####.#####', '....##....'].join('\n');

  const builder = new CircuitBuilder(10, 3);
  builder.stampAscii(pattern, 0, 0);

  if (direction === 'right') {
    builder
      .addProbe('IN', 0, 1, 'input')
      .addProbe('OUT', 9, 1, 'output')
      .addRegion('DIODE_RIGHT', 0, 0, 10, 3);
  } else {
    builder
      .addProbe('IN', 9, 1, 'input')
      .addProbe('OUT', 0, 1, 'output')
      .addRegion('DIODE_LEFT', 0, 0, 10, 3);
  }

  return {
    ...builder.build(),
    kind: 'diode',
    inputNames: ['IN'],
    outputName: 'OUT',
    latencyTicks: 9,
  };
}

/**
 * Builds a genuine, diode-isolated 2-input Wireworld `OR` gate (`OUT = A OR B`).
 *
 * Each input passes through a forward Wireworld diode before converging at the output
 * junction so pulses never echo backwards across inputs.
 *
 * @returns Compiled {@link GateCircuit} with `A`, `B` input probes and `OUT` output probe.
 */
export function createOrGate(): GateCircuit {
  // Two right-conducting diodes at y=1 and y=5 converging through diagonals at (12, 3) -> OUT (15, 3).
  const layout = [
    '....##..........',
    '#####.####......',
    '....##....#.....',
    '...........#####',
    '....##....#.....',
    '#####.####......',
    '....##..........',
  ].join('\n');

  const builder = new CircuitBuilder(16, 7);
  builder
    .stampAscii(layout, 0, 0)
    .addProbe('A', 0, 1, 'input')
    .addProbe('B', 0, 5, 'input')
    .addProbe('OUT', 15, 3, 'output')
    .addRegion('OR_GATE', 0, 0, 16, 7);

  return {
    ...builder.build(),
    kind: 'or',
    inputNames: ['A', 'B'],
    outputName: 'OUT',
    latencyTicks: 15,
  };
}

/**
 * Builds a genuine Wireworld `NOT` gate (`OUT = CLK AND NOT A`) using 3-head suppression.
 *
 * Input `A` passes through a forward diode and fans into a 3-cell inhibitor bar `(8..10, 5)`
 * directly above the output junction `(9, 6)`. When `A = 1`, three simultaneous heads suppress
 * the synchronized `CLK` pulse arriving at `(8, 7)` (since `3` or `4` heads fail the `1..2`
 * Wireworld ignition rule). When `A = 0`, the `CLK` pulse passes cleanly through `(9, 6)` to `OUT`.
 *
 * @returns Compiled {@link GateCircuit} with `A` and `CLK` input probes and `OUT` output probe.
 */
export function createNotGate(): GateCircuit {
  // Both A(0,1) and CLK(0,7) reach the collision zone around O=(12,6) at exact tick 15:
  // - A path (15 ticks to 3-bar): (0,1)..(9,1) [9] -> (10,1) [10] -> (11,1) [11]
  //   -> (12,2) [12] -> (12,3) [13] -> (12,4) [14] -> 3-bar (11..13,5) [15].
  // - CLK path (15 ticks to (11,7), 135-deg bends so no diagonal shortcuts):
  //   (0,7)->(1,7) [1] -> (2,8)..(2,10) [4] -> (3,11)..(5,11) [7]
  //   -> (6,10)..(6,8) [10] -> (7,7)..(11,7) [15].
  // - Exit: (12,6) [16] -> (13,7)..(16,7) [20].
  const builder = new CircuitBuilder(17, 12);
  builder
    // Input A + right diode
    .stampAscii(['....##....', '#####.####', '....##....'].join('\n'), 0, 0)
    .drawSegment(10, 1, 11, 1)
    .drawSegment(12, 2, 12, 4)
    .drawSegment(11, 5, 13, 5)
    // Junction O = (12, 6)
    .setCell(12, 6, CellState.Conductor)
    // Output wire (13, 7) -> (16, 7)
    .drawSegment(13, 7, 16, 7)
    // CLK path (0, 7) -> (11, 7) in 15 ticks
    .drawSegment(0, 7, 1, 7)
    .drawSegment(2, 8, 2, 10)
    .drawSegment(3, 11, 5, 11)
    .drawSegment(6, 10, 6, 8)
    .drawSegment(7, 7, 11, 7)
    .addProbe('A', 0, 1, 'input')
    .addProbe('CLK', 0, 7, 'input')
    .addProbe('OUT', 16, 7, 'output')
    .addRegion('NOT_GATE', 0, 0, 17, 12);

  return {
    ...builder.build(),
    kind: 'not',
    inputNames: ['A', 'CLK'],
    outputName: 'OUT',
    latencyTicks: 20,
  };
}
