import {
  type BuiltCircuit,
  CellState,
  CircuitBuilder,
} from '../core/index.ts';
import { createAndGate, createOrGate, createXorGate } from './gates.ts';

/**
 * Compiled multi-output Wireworld arithmetic/routing circuit with latency metadata.
 */
export interface AdderCircuit extends BuiltCircuit {
  /** Component kind identifier (`'crossover'`, `'half-adder'`, or `'full-adder'`). */
  readonly kind: 'crossover' | 'half-adder' | 'full-adder';
  /** Ordered input probe names. */
  readonly inputNames: readonly string[];
  /** Ordered output probe names. */
  readonly outputNames: readonly string[];
  /** Propagation delay in CA ticks from external pulse injection to synchronized output observation. */
  readonly latencyTicks: number;
}

const RIGHT_DIODE_ASCII = ['....##....', '#####.####', '....##....'].join('\n');

/**
 * Draws a +8-tick 135-degree octagonal delay detour starting from `(startX, y)` and
 * returning to `(startX + 7, y)`, avoiding diagonal corner shortcuts.
 */
function drawOctagonalDelay(
  builder: CircuitBuilder,
  startX: number,
  y: number,
  direction: 'up' | 'down',
): void {
  const s = direction === 'up' ? -1 : 1;
  builder
    .setCell(startX, y, CellState.Conductor)
    .drawSegment(startX + 1, y + s, startX + 1, y + s * 5)
    .drawSegment(startX + 2, y + s * 6, startX + 5, y + s * 6)
    .drawSegment(startX + 6, y + s * 5, startX + 6, y + s)
    .setCell(startX + 7, y, CellState.Conductor);
}

/**
 * Builds a planar 2D Wireworld signal crossover (`OUT_B = B`, `OUT_A = A`) from three
 * {@link createXorGate} stages (`X = A XOR B`, `OUT_B = A XOR X`, `OUT_A = X XOR B`).
 *
 * Both outputs are synchronized to arrive at the exact same tick (`latencyTicks = 51`).
 *
 * @returns Compiled {@link AdderCircuit} with inputs `['A', 'B']` and outputs `['OUT_B', 'OUT_A']`.
 */
export function createWireCrossover(): AdderCircuit {
  const xorGate = createXorGate();
  const builder = new CircuitBuilder(52, 17);

  builder
    // Input diodes isolate A (y=2) and B (y=12) from downstream XOR echoes
    .stampAscii(RIGHT_DIODE_ASCII, 0, 1)
    .stampAscii(RIGHT_DIODE_ASCII, 0, 11)
    // Middle XOR stage computes X = A XOR B
    .stampGrid(xorGate.grid, 13, 4)
    // Split A at (10,2): straight bypass to XOR_TOP.A (34,2), diagonal branch to XOR_MID.A (13,5)
    .setCell(10, 2, CellState.Conductor)
    .drawSegment(11, 3, 12, 4)
    .drawSegment(11, 2, 34, 2)
    // Split B at (10,12): diagonal branch to XOR_MID.B (13,9), bypass to XOR_BOT.B (34,14)
    .setCell(10, 12, CellState.Conductor)
    .drawSegment(11, 11, 12, 10)
    .drawSegment(11, 12, 20, 12)
    .setCell(21, 13, CellState.Conductor)
    .drawSegment(22, 14, 34, 14)
    // Output XOR stages: XOR_TOP computes A XOR X = B; XOR_BOT computes X XOR B = A
    .stampGrid(xorGate.grid, 34, 1, { transparentEmpty: true })
    .stampGrid(xorGate.grid, 34, 9, { transparentEmpty: true })
    // Route XOR_MID.OUT (30,7) symmetrically to XOR_TOP.B (34,6) and XOR_BOT.A (34,10)
    .setCell(31, 7, CellState.Conductor)
    .setCell(32, 7, CellState.Conductor)
    .setCell(33, 6, CellState.Conductor)
    .setCell(31, 8, CellState.Conductor)
    .setCell(32, 9, CellState.Conductor)
    .setCell(33, 10, CellState.Conductor)
    .addProbe('A', 0, 2, 'input')
    .addProbe('B', 0, 12, 'input')
    .addProbe('OUT_B', 51, 4, 'output')
    .addProbe('OUT_A', 51, 12, 'output')
    .addRegion('CROSSOVER', 0, 0, 52, 17);

  return {
    ...builder.build(),
    kind: 'crossover',
    inputNames: ['A', 'B'],
    outputNames: ['OUT_B', 'OUT_A'],
    latencyTicks: 51,
  };
}

/**
 * Builds a genuine planar Wireworld **Half-Adder** (`SUM = A XOR B`, `CARRY = A AND B`)
 * using {@link createWireCrossover}, {@link createXorGate}, and {@link createAndGate}.
 *
 * `SUM` and `CARRY` are delay-equalized to emerge at the exact same column (`x = 104`) on
 * the exact same CA generation (`latencyTicks = 112`).
 *
 * @returns Compiled {@link AdderCircuit} with inputs `['A', 'B']` and outputs `['SUM', 'CARRY']`.
 */
export function createHalfAdder(): AdderCircuit {
  const crossover = createWireCrossover();
  const xorGate = createXorGate();
  const andGate = createAndGate();
  const builder = new CircuitBuilder(105, 38);

  builder
    .stampAscii(RIGHT_DIODE_ASCII, 0, 1)
    .stampAscii(RIGHT_DIODE_ASCII, 0, 21)
    .stampGrid(crossover.grid, 15, 5)
    // Fan out A: straight top wire to XOR.A and diagonal branch into Crossover.A
    .setCell(10, 2, CellState.Conductor)
    .drawSegment(11, 3, 14, 6)
    .drawSegment(11, 2, 66, 2)
    // Fan out B: diagonal branch into Crossover.B and straight bottom wire to AND.A
    .setCell(10, 22, CellState.Conductor)
    .drawSegment(11, 21, 14, 18)
    .drawSegment(11, 22, 66, 22)
    // Top XOR gate computes SUM = A XOR B
    .stampGrid(xorGate.grid, 73, 3)
    .drawSegment(67, 2, 71, 2)
    .setCell(72, 3, CellState.Conductor)
    .drawSegment(67, 9, 72, 9)
    // Bottom AND gate computes CARRY = A AND B
    .stampGrid(andGate.grid, 73, 17, { transparentEmpty: true })
    .setCell(67, 17, CellState.Conductor)
    .drawSegment(68, 18, 72, 18)
    .drawSegment(67, 23, 72, 28);

  // Equalize SUM path (+8 ticks) to match AND gate propagation latency
  drawOctagonalDelay(builder, 91, 6, 'up');
  builder
    .drawSegment(99, 6, 104, 6)
    .addProbe('A', 0, 2, 'input')
    .addProbe('B', 0, 22, 'input')
    .addProbe('SUM', 104, 6, 'output')
    .addProbe('CARRY', 104, 30, 'output')
    .addRegion('HALF_ADDER', 0, 0, 105, 38);

  return {
    ...builder.build(),
    kind: 'half-adder',
    inputNames: ['A', 'B'],
    outputNames: ['SUM', 'CARRY'],
    latencyTicks: 112,
  };
}

/**
 * Builds a genuine planar Wireworld **Full-Adder** (`SUM = A XOR B XOR CIN`,
 * `COUT = (A AND B) OR (CIN AND (A XOR B))`) composed from two {@link createHalfAdder}
 * units, a {@link createWireCrossover}, and an {@link createOrGate}.
 *
 * Both `SUM` and `COUT` are delay-equalized to fire on the exact same tick (`latencyTicks = 307`).
 *
 * @returns Compiled {@link AdderCircuit} with inputs `['A', 'B', 'CIN']` and outputs `['SUM', 'COUT']`.
 */
export function createFullAdder(): AdderCircuit {
  const halfAdder = createHalfAdder();
  const crossover = createWireCrossover();
  const orGate = createOrGate();
  const builder = new CircuitBuilder(294, 58);

  // Stage 1: HA1(A, B) -> (S1, C1), while CIN bypasses below with matching +8 tick delay
  builder
    .stampGrid(halfAdder.grid, 0, 0)
    .stampAscii(RIGHT_DIODE_ASCII, 0, 39)
    .setCell(10, 40, CellState.Conductor);
  drawOctagonalDelay(builder, 10, 40, 'down');
  builder
    .drawSegment(18, 40, 106, 40)
    // Stage 2: Crossover swaps C1 (y=30) and CIN (y=40) while S1 runs straight above
    .drawSegment(105, 30, 106, 30)
    .stampGrid(crossover.grid, 107, 28, { transparentEmpty: true })
    .drawSegment(105, 6, 158, 6)
    // Stage 3: HA2(S1, CIN) -> (SUM, C2)
    .setCell(159, 6, CellState.Conductor)
    .drawSegment(160, 7, 164, 11)
    .drawSegment(159, 32, 164, 32)
    .stampGrid(halfAdder.grid, 165, 10, { transparentEmpty: true })
    // Route C1 (158,40) below HA2 with matching +8 tick delay to OR.B (276,45)
    .drawSegment(159, 41, 168, 50);
  drawOctagonalDelay(builder, 169, 50, 'down');
  builder
    .drawSegment(177, 50, 271, 50)
    .drawSegment(272, 49, 275, 46)
    // Stage 4: OR(C2, C1) -> COUT (291, 43); extend HA2.SUM straight to (291, 16)
    .stampGrid(orGate.grid, 276, 40, { transparentEmpty: true })
    .drawSegment(270, 40, 274, 40)
    .setCell(275, 41, CellState.Conductor)
    .drawSegment(270, 16, 291, 16)
    .addProbe('A', 0, 2, 'input')
    .addProbe('B', 0, 22, 'input')
    .addProbe('CIN', 0, 40, 'input')
    .addProbe('SUM', 291, 16, 'output')
    .addProbe('COUT', 291, 43, 'output')
    .addRegion('FULL_ADDER', 0, 0, 294, 58);

  return {
    ...builder.build(),
    kind: 'full-adder',
    inputNames: ['A', 'B', 'CIN'],
    outputNames: ['SUM', 'COUT'],
    latencyTicks: 307,
  };
}
