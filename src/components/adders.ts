import {
  type BuiltCircuit,
  CellState,
  CircuitBuilder,
  type Grid,
} from '../core/index.ts';
import { createAndGate, createNotGate, createOrGate, createXorGate, isProbeHigh } from './gates.ts';

/**
 * Compiled multi-output Wireworld arithmetic/routing circuit with latency metadata.
 */
export interface AdderCircuit extends BuiltCircuit {
  /** Component kind identifier. */
  readonly kind: 'crossover' | 'half-adder' | 'full-adder' | 'adder8' | 'subtractor8';
  /** Ordered input probe names. */
  readonly inputNames: readonly string[];
  /** Ordered output probe names. */
  readonly outputNames: readonly string[];
  /** Propagation delay in CA ticks from external pulse injection to synchronized output observation. */
  readonly latencyTicks: number;
}

const RIGHT_DIODE_ASCII = ['....##....', '#####.####', '....##....'].join('\n');
const BIT_ROW_STRIDE = 62;
const FULL_ADDER_STAGE_PERIOD = 876;

/**
 * Validates that an operand is an unsigned 8-bit integer (`0..255`).
 *
 * @param value - Integer candidate.
 * @param label - Parameter label for error messages.
 * @returns Validated integer in `[0, 255]`.
 * @throws `RangeError` When `value` is not an integer in `[0, 255]`.
 */
export function assertUint8(value: number, label = 'value'): number {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new RangeError(`Invalid ${label}: expected integer in [0, 255], got ${String(value)}.`);
  }
  return value;
}

/**
 * Reads an 8-bit unsigned integer from bit probes `${prefix}0`..`${prefix}7` on `grid`.
 *
 * @param grid - Simulated Wireworld grid.
 * @param circuit - Compiled circuit owning the probes.
 * @param prefix - Probe name prefix (e.g., `'S'` or `'D'`).
 * @returns Unsigned 8-bit value (`0..255`).
 * @throws `Error` When any bit probe `${prefix}0`..`${prefix}7` is missing.
 */
export function readByteProbes(grid: Grid, circuit: BuiltCircuit, prefix: string): number {
  let value = 0;
  for (let i = 0; i < 8; i += 1) {
    const probe = circuit.probes.get(`${prefix}${i}`);
    if (!probe) {
      throw new Error(`Missing bit probe "${prefix}${i}".`);
    }
    if (isProbeHigh(grid, probe)) {
      value |= 1 << i;
    }
  }
  return value;
}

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

/**
 * Draws a planar Wireworld serpentine delay wire from `(xStart, yStart)` to `(xEnd, yEnd)`
 * adding `extraTicks` even ticks over `xEnd - xStart` using 135-degree U-turns.
 *
 * @param builder - Target {@link CircuitBuilder}.
 * @param xStart - Starting column coordinate.
 * @param xEnd - Ending column coordinate.
 * @param yStart - Starting row coordinate.
 * @param yEnd - Ending row coordinate.
 * @param extraTicks - Even number of delay ticks above `xEnd - xStart`.
 * @param maxSegmentWidth - Maximum single-hairpin horizontal width (defaults to `770`).
 */
export function drawSerpentineDelay(
  builder: CircuitBuilder,
  xStart: number,
  xEnd: number,
  yStart: number,
  yEnd: number,
  extraTicks: number,
  maxSegmentWidth = 770,
): void {
  if (extraTicks === 0) {
    builder.drawSegment(xStart, yStart, xEnd, yEnd);
    return;
  }

  let hairpins = 1;
  while (hairpins < 4 && (extraTicks - 4 * hairpins) / (2 * hairpins) > maxSegmentWidth) {
    hairpins += 1;
  }

  const totalHalf = (extraTicks - 4 * hairpins) / 2;
  const baseWidth = Math.floor(totalHalf / hairpins);
  const remainder = totalHalf % hairpins;
  const xBase = xStart + 2;

  builder.drawSegment(xStart, yStart, xBase, yStart);
  let curY = yStart;

  for (let i = 0; i < hairpins; i += 1) {
    const w = baseWidth + (i < remainder ? 1 : 0);
    if (w > 0) {
      builder.drawSegment(xBase, curY, xBase + w, curY);
      builder.drawSegment(xBase + w, curY + 2, xBase, curY + 2);
    } else {
      builder.setCell(xBase, curY + 2, CellState.Conductor);
    }
    builder.setCell(xBase + w + 1, curY + 1, CellState.Conductor);
    builder.setCell(xBase - 1, curY + 3, CellState.Conductor);
    builder.setCell(xBase, curY + 4, CellState.Conductor);
    curY += 4;
  }

  const rise = Math.abs(curY - yEnd);
  const diagStartX = xEnd - rise;
  builder.drawSegment(xBase, curY, diagStartX, curY);
  builder.drawSegment(diagStartX, curY, xEnd, yEnd);
}

/**
 * Splits a signal vertically by `+/- delta` rows without diagonal corner shortcuts.
 *
 * @param builder - Target {@link CircuitBuilder}.
 * @param x - Branch junction column.
 * @param y - Center row coordinate.
 * @param delta - Symmetric vertical half-span (`>= 2`).
 * @param xNext - Destination column for both horizontal output branches.
 */
export function splitVerticalSymmetric(
  builder: CircuitBuilder,
  x: number,
  y: number,
  delta: number,
  xNext: number,
): void {
  builder.drawSegment(x + 1, y - 1, x + 1, y - delta + 1);
  builder.drawSegment(x + 1, y + 1, x + 1, y + delta - 1);
  builder.drawSegment(x + 2, y - delta, xNext, y - delta);
  builder.drawSegment(x + 2, y + delta, xNext, y + delta);
}

/**
 * Builds a genuine planar **8-bit Ripple-Carry Adder** inside the 4-state Wireworld CA by
 * chaining eight {@link createFullAdder} stages with carry-return channels, {@link createWireCrossover}
 * lane swaps, and serpentine delay equalization.
 *
 * All outputs (`S0..S7` and `COUT`) arrive simultaneously at exact generation `latencyTicks = 8173`.
 *
 * @returns Compiled {@link AdderCircuit} with inputs `A0..A7`, `B0..B7`, `CIN` and outputs `S0..S7`, `COUT`.
 */
export function createRippleCarryAdder8(): AdderCircuit {
  const fullAdder = createFullAdder();
  const crossover = createWireCrossover();

  const xFa = 930;
  const xC1 = xFa - 124;
  const xC2 = xFa - 62;
  const rightCoilStart = xFa + 295;
  const outX = rightCoilStart + 800;
  const width = outX + 2;
  const height = 7 * BIT_ROW_STRIDE + 58;

  const builder = new CircuitBuilder(width, height);
  const inputNames: string[] = [];
  const outputNames: string[] = [];

  for (let i = 0; i < 8; i += 1) {
    const yi = i * BIT_ROW_STRIDE;
    builder.stampGrid(fullAdder.grid, xFa, yi, { transparentEmpty: true });

    const leftExtra = i * FULL_ADDER_STAGE_PERIOD;
    const rightExtra = (7 - i) * FULL_ADDER_STAGE_PERIOD;

    if (i === 0) {
      builder.drawSegment(0, yi + 2, xFa - 1, yi + 2);
      builder.drawSegment(0, yi + 22, xFa - 1, yi + 22);
      builder.drawSegment(0, yi + 40, xFa - 1, yi + 40);
      builder.addProbe('CIN', 0, yi + 40, 'input');
    } else {
      const yPrev = (i - 1) * BIT_ROW_STRIDE;
      builder
        .drawSegment(xFa + 292, yPrev + 44, xFa + 295, yPrev + 47)
        .drawSegment(xFa + 295, yPrev + 48, xFa + 295, yPrev + 58)
        .setCell(xFa + 294, yPrev + 59, CellState.Conductor)
        .drawSegment(xFa + 293, yPrev + 59, xC1 - 3, yPrev + 59)
        .drawSegment(xC1 - 4, yPrev + 60, xC1 - 4, yi + 1)
        .setCell(xC1 - 3, yi + 2, CellState.Conductor)
        .drawSegment(xC1 - 2, yi + 2, xC1 - 1, yi + 2);

      builder.stampGrid(crossover.grid, xC1, yi, { transparentEmpty: true });
      builder.stampGrid(crossover.grid, xC2, yi + 20, { transparentEmpty: true });

      builder
        .setCell(xC1 + 52, yi + 3, CellState.Conductor)
        .drawSegment(xC1 + 53, yi + 2, xFa - 1, yi + 2);
      builder
        .drawSegment(xC1 + 52, yi + 13, xC1 + 60, yi + 21)
        .setCell(xC1 + 61, yi + 22, CellState.Conductor);
      builder
        .setCell(xC2 + 52, yi + 23, CellState.Conductor)
        .drawSegment(xC2 + 53, yi + 22, xFa - 1, yi + 22);
      builder
        .drawSegment(xC2 + 52, yi + 33, xC2 + 59, yi + 40)
        .drawSegment(xC2 + 60, yi + 40, xFa - 1, yi + 40);

      drawSerpentineDelay(builder, 0, xC1 - 1, yi + 2, yi + 12, leftExtra);
      drawSerpentineDelay(builder, 0, xC2 - 1, yi + 22, yi + 32, leftExtra);
    }

    builder.drawSegment(xFa + 292, yi + 16, rightCoilStart, yi + 16);
    drawSerpentineDelay(builder, rightCoilStart, outX, yi + 16, yi + 16, rightExtra);

    builder.addProbe(`A${i}`, 0, yi + 2, 'input');
    builder.addProbe(`B${i}`, 0, yi + 22, 'input');
    builder.addProbe(`S${i}`, outX, yi + 16, 'output');
    inputNames.push(`A${i}`, `B${i}`);
    outputNames.push(`S${i}`);
  }

  inputNames.push('CIN');
  const y7 = 7 * BIT_ROW_STRIDE;
  builder.drawSegment(xFa + 292, y7 + 43, outX, y7 + 43);
  builder.addProbe('COUT', outX, y7 + 43, 'output');
  outputNames.push('COUT');
  builder.addRegion('ADDER8', 0, 0, width, height);

  return {
    ...builder.build(),
    kind: 'adder8',
    inputNames,
    outputNames,
    latencyTicks: 8173,
  };
}

/**
 * Builds a genuine planar **8-bit Two's-Complement Subtractor** (`D = A + ~B + 1`) inside
 * the 4-state Wireworld CA by combining a symmetric `CLK` distribution H-tree, eight
 * {@link createNotGate} inverters for `~B`, carry-in `+1` injection, and {@link createRippleCarryAdder8}.
 *
 * Pulse `CLK` alongside `A0..A7` and `B0..B7` at tick 0; `D0..D7` and `COUT` (`1` when `A >= B`)
 * emerge simultaneously at exact generation `latencyTicks = 8890`.
 *
 * @returns Compiled {@link AdderCircuit} with inputs `A0..A7`, `B0..B7`, `CLK` and outputs `D0..D7`, `COUT`.
 */
export function createSubtractor8(): AdderCircuit {
  const notGate = createNotGate();
  const adder8 = createRippleCarryAdder8();

  const xInput = 231;
  const xNot = 480;
  const xAddOffset = 502;
  const width = xAddOffset + adder8.grid.width;
  const height = adder8.grid.height;

  const builder = new CircuitBuilder(width, height);
  builder.stampGrid(adder8.grid, xAddOffset, 0);

  // Symmetric 8-leaf CLK binary H-tree from (0, 245) to x=228 across all 8 bit slices
  builder.drawSegment(0, 245, 4, 245);
  splitVerticalSymmetric(builder, 4, 245, 124, 8);
  splitVerticalSymmetric(builder, 8, 121, 62, 12);
  splitVerticalSymmetric(builder, 8, 369, 62, 12);
  for (const midY of [59, 183, 307, 431]) {
    splitVerticalSymmetric(builder, 12, midY, 31, 228);
  }

  const inputNames: string[] = [];
  const outputNames: string[] = [];

  for (let i = 0; i < 8; i += 1) {
    const yi = i * BIT_ROW_STRIDE;
    builder.stampGrid(notGate.grid, xNot, yi + 21, { transparentEmpty: true });
    builder.drawSegment(229, yi + 28, xNot - 1, yi + 28);
    builder.drawSegment(xNot + 17, yi + 27, xAddOffset, yi + 22);

    drawSerpentineDelay(builder, xInput, xAddOffset - 1, yi + 2, yi + 2, 446);
    drawSerpentineDelay(builder, xInput, xNot - 1, yi + 22, yi + 22, 442);

    builder.addProbe(`A${i}`, xInput, yi + 2, 'input');
    builder.addProbe(`B${i}`, xInput, yi + 22, 'input');
    const sumProbe = adder8.probes.get(`S${i}`)!;
    builder.addProbe(`D${i}`, xAddOffset + sumProbe.x, sumProbe.y, 'output');
    inputNames.push(`A${i}`, `B${i}`);
    outputNames.push(`D${i}`);
  }

  // Feed CLK[0] into Adder8.CIN for two's-complement +1
  builder.drawSegment(229, 29, 240, 40);
  drawSerpentineDelay(builder, 241, xAddOffset - 1, 40, 40, 4);

  builder.addProbe('CLK', 0, 245, 'input');
  inputNames.push('CLK');
  const coutProbe = adder8.probes.get('COUT')!;
  builder.addProbe('COUT', xAddOffset + coutProbe.x, coutProbe.y, 'output');
  outputNames.push('COUT');
  builder.addRegion('SUBTRACTOR8', 0, 0, width, height);

  return {
    ...builder.build(),
    kind: 'subtractor8',
    inputNames,
    outputNames,
    latencyTicks: 8890,
  };
}
