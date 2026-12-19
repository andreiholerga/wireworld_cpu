import {
  type BuiltCircuit,
  CellState,
  CircuitBuilder,
  type Grid,
} from '../core/index.ts';
import {
  type AdderCircuit,
  assertUint8,
  createRippleCarryAdder8,
  createSubtractor8,
  drawSerpentineDelay,
  readByteProbes,
  splitVerticalSymmetric,
} from './adders.ts';
import { createAndGate, createNotGate, createOrGate, isProbeHigh } from './gates.ts';

/**
 * Compiled Wireworld ALU sub-circuit with typed input/output probe metadata and propagation delay.
 */
export interface AluCircuit extends BuiltCircuit {
  /** ALU sub-circuit kind identifier. */
  readonly kind: 'zero-detector8' | 'multiplier-stage8';
  /** Ordered input probe names. */
  readonly inputNames: readonly string[];
  /** Ordered output probe names. */
  readonly outputNames: readonly string[];
  /** Propagation delay in CA ticks from external pulse injection to synchronized output observation. */
  readonly latencyTicks: number;
}

/**
 * Result of executing an 8-bit multiplication inside the Wireworld cellular automaton.
 */
export interface MultiplyResult {
  /** Low 8 bits of the product (`(a * b) & 0xff`). */
  readonly product: number;
  /** Full 16-bit unsigned product (`a * b`). */
  readonly product16: number;
  /** `true` when the 16-bit product exceeds `255` (unsigned overflow / carry out of bit 7). */
  readonly carry: boolean;
  /** `true` when the 16-bit product exceeds `255`. */
  readonly overflow: boolean;
  /** `true` when the 8-bit `product` is `0`. */
  readonly zero: boolean;
  /** Total Wireworld CA generations simulated across all multiply stages. */
  readonly ticksExecuted: number;
}

/**
 * Result of executing an 8-bit unsigned division inside the Wireworld cellular automaton.
 */
export interface DivideResult {
  /** Integer quotient `Math.floor(dividend / divisor)` (`0` on divide-by-zero). */
  readonly quotient: number;
  /** Integer remainder `dividend % divisor` (`0` on divide-by-zero). */
  readonly remainder: number;
  /** `true` when the Wireworld zero-detector flags `divisor === 0`. */
  readonly divideByZero: boolean;
  /** `true` when `quotient === 0`. */
  readonly zero: boolean;
  /** Total Wireworld CA generations simulated across zero detection and trial subtractions. */
  readonly ticksExecuted: number;
}

/**
 * Reusable compiled Wireworld CA circuits for 8-bit multiplication and division.
 */
export interface ArithmeticCircuits {
  readonly multiplierStage: AluCircuit;
  readonly adder8: AdderCircuit;
  readonly subtractor8: AdderCircuit;
  readonly zeroDetector8: AluCircuit;
}

const BIT_ROW_STRIDE = 62;
const ZERO_DETECTOR_INPUT_YS = [2, 6, 18, 22, 34, 38, 50, 54] as const;

/**
 * Helper that injects pulses onto a 1-column-shifted copy of `circuit.grid` and steps
 * for `circuit.latencyTicks`, returning the resulting grid with probes shifted by `+1`.
 */
export function runCircuitOnce(
  circuit: BuiltCircuit & { readonly latencyTicks: number },
  activeInputs: readonly string[],
  stepFn: (grid: Grid, ticks: number) => Grid,
): { readonly grid: Grid; readonly shiftedProbes: BuiltCircuit } {
  const builder = new CircuitBuilder(circuit.grid.width + 1, circuit.grid.height);
  builder.stampGrid(circuit.grid, 1, 0);

  for (const name of activeInputs) {
    const probe = circuit.probes.get(name)!;
    builder.setCell(probe.x, probe.y, CellState.ElectronTail);
    builder.setCell(probe.x + 1, probe.y, CellState.ElectronHead);
  }

  const outGrid = stepFn(builder.buildGrid(), circuit.latencyTicks);
  const shiftedProbes: BuiltCircuit = {
    grid: outGrid,
    probes: new Map(
      Array.from(circuit.probes.entries()).map(([k, p]) => [k, { ...p, x: p.x + 1 }]),
    ),
    regions: circuit.regions,
  };
  return { grid: outGrid, shiftedProbes };
}

/**
 * Collects active input probe names for an 8-bit unsigned operand (`0..255`).
 */
export function collectByteInputNames(prefix: string, value: number, out: string[]): void {
  for (let i = 0; i < 8; i += 1) {
    if ((value >> i) & 1) {
      out.push(`${prefix}${i}`);
    }
  }
}

/**
 * Builds a genuine planar Wireworld **8-bit Zero Detector** (`Z = CLK AND NOT(X0 OR ... OR X7)`).
 *
 * Uses a 3-level binary tree of seven {@link createOrGate} instances feeding a {@link createNotGate}
 * synchronized with `CLK` (`latencyTicks = 96`).
 *
 * @returns Compiled {@link AluCircuit} with inputs `X0..X7`, `CLK` and output `Z`.
 */
export function createZeroDetector8(): AluCircuit {
  const orGate = createOrGate();
  const notGate = createNotGate();
  const builder = new CircuitBuilder(94, 62);

  for (let k = 0; k < 4; k += 1) {
    builder.stampGrid(orGate.grid, 0, 1 + k * 16, { transparentEmpty: true });
  }
  builder.stampGrid(orGate.grid, 24, 9, { transparentEmpty: true });
  builder.stampGrid(orGate.grid, 24, 41, { transparentEmpty: true });

  builder.drawSegment(16, 4, 18, 4).drawSegment(19, 5, 23, 9);
  builder.drawSegment(16, 20, 18, 20).drawSegment(19, 19, 23, 15);
  builder.drawSegment(16, 36, 18, 36).drawSegment(19, 37, 23, 41);
  builder.drawSegment(16, 52, 18, 52).drawSegment(19, 51, 23, 47);

  builder.stampGrid(orGate.grid, 58, 25, { transparentEmpty: true });
  builder.drawSegment(40, 12, 44, 12).drawSegment(45, 13, 57, 25);
  builder.drawSegment(40, 44, 44, 44).drawSegment(45, 43, 57, 31);

  builder.stampGrid(notGate.grid, 76, 27, { transparentEmpty: true });
  builder.drawSegment(74, 28, 75, 28);
  builder.drawSegment(0, 60, 50, 60).drawSegment(51, 59, 75, 35);

  const inputNames: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    const name = `X${i}`;
    builder.addProbe(name, 0, ZERO_DETECTOR_INPUT_YS[i], 'input');
    inputNames.push(name);
  }
  builder.addProbe('CLK', 0, 60, 'input');
  inputNames.push('CLK');
  builder.addProbe('Z', 92, 34, 'output');
  builder.addRegion('ZERO_DETECTOR8', 0, 0, 94, 62);

  return {
    ...builder.build(),
    kind: 'zero-detector8',
    inputNames,
    outputNames: ['Z'],
    latencyTicks: 96,
  };
}

/**
 * Builds a genuine planar Wireworld **8-bit Shift-and-Add Multiplier Stage** (`SUM = ACC + (BIT_EN ? PARTIAL : 0)`).
 *
 * Combines a symmetric `BIT_EN` binary H-tree, eight {@link createAndGate} partial-product gates,
 * delay-equalized `ACC0..ACC7` lines, and {@link createRippleCarryAdder8} (`latencyTicks = 8915`).
 *
 * @returns Compiled {@link AluCircuit} with inputs `ACC0..ACC7`, `P0..P7`, `BIT_EN` and outputs `S0..S7`, `COUT`.
 */
export function createMultiplierStage8(): AluCircuit {
  const andGate = createAndGate();
  const adder8 = createRippleCarryAdder8();

  const xInput = 231;
  const xAnd = 480;
  const xAddOffset = 524;
  const width = xAddOffset + adder8.grid.width;
  const height = adder8.grid.height;

  const builder = new CircuitBuilder(width, height);
  builder.stampGrid(adder8.grid, xAddOffset, 0);

  // Symmetric 8-leaf BIT_EN binary H-tree from (0, 250) to (228, y_i + 33)
  builder.drawSegment(0, 250, 4, 250);
  splitVerticalSymmetric(builder, 4, 250, 124, 8);
  splitVerticalSymmetric(builder, 8, 126, 62, 12);
  splitVerticalSymmetric(builder, 8, 374, 62, 12);
  for (const midY of [64, 188, 312, 436]) {
    splitVerticalSymmetric(builder, 12, midY, 31, 228);
  }

  const inputNames: string[] = [];
  const outputNames: string[] = [];

  for (let i = 0; i < 8; i += 1) {
    const yi = i * BIT_ROW_STRIDE;
    builder.stampGrid(andGate.grid, xAnd, yi + 21, { transparentEmpty: true });
    builder.drawSegment(229, yi + 33, xAnd - 1, yi + 33);
    builder.drawSegment(xAnd + 32, yi + 33, xAnd + 43, yi + 22);

    drawSerpentineDelay(builder, xInput, xAnd - 1, yi + 22, yi + 22, 442);
    drawSerpentineDelay(builder, xInput, xAddOffset - 1, yi + 2, yi + 2, 450);

    builder.addProbe(`ACC${i}`, xInput, yi + 2, 'input');
    builder.addProbe(`P${i}`, xInput, yi + 22, 'input');
    const sumProbe = adder8.probes.get(`S${i}`)!;
    builder.addProbe(`S${i}`, xAddOffset + sumProbe.x, sumProbe.y, 'output');
    inputNames.push(`ACC${i}`, `P${i}`);
    outputNames.push(`S${i}`);
  }

  builder.addProbe('BIT_EN', 0, 250, 'input');
  inputNames.push('BIT_EN');
  const coutProbe = adder8.probes.get('COUT')!;
  builder.addProbe('COUT', xAddOffset + coutProbe.x, coutProbe.y, 'output');
  outputNames.push('COUT');
  builder.addRegion('MULTIPLIER_STAGE8', 0, 0, width, height);

  return {
    ...builder.build(),
    kind: 'multiplier-stage8',
    inputNames,
    outputNames,
    latencyTicks: 8916,
  };
}

/**
 * Evaluates whether an 8-bit unsigned value is `0` inside the Wireworld {@link createZeroDetector8} CA.
 *
 * @param value - Unsigned 8-bit integer (`0..255`).
 * @param stepFn - Wireworld CA stepper (`stepGrid`).
 * @param zeroDetector - Optional prebuilt {@link createZeroDetector8} circuit.
 * @returns `true` if `value === 0`, plus ticks executed.
 * @throws `RangeError` When `value` is not an integer in `[0, 255]`.
 */
export function isZeroWithWireworld(
  value: number,
  stepFn: (grid: Grid, ticks: number) => Grid,
  zeroDetector: AluCircuit = createZeroDetector8(),
): { readonly zero: boolean; readonly ticksExecuted: number } {
  const byte = assertUint8(value, 'zero-detector operand');
  const inputs = ['CLK'];
  collectByteInputNames('X', byte, inputs);
  const { grid, shiftedProbes } = runCircuitOnce(zeroDetector, inputs, stepFn);
  const z = isProbeHigh(grid, shiftedProbes.probes.get('Z')!);
  return { zero: z, ticksExecuted: zeroDetector.latencyTicks };
}

/**
 * Computes `a * b` (`0..255 * 0..255`) using 8 shift-and-add passes executed genuinely
 * inside the 4-state Wireworld cellular automaton ({@link createMultiplierStage8} + {@link createRippleCarryAdder8}).
 *
 * @param a - Unsigned 8-bit multiplicand (`0..255`).
 * @param b - Unsigned 8-bit multiplier (`0..255`).
 * @param stepFn - Wireworld CA stepper (`stepGrid`).
 * @param circuits - Optional prebuilt arithmetic circuits for reuse.
 * @returns 8-bit wrapped `product`, full 16-bit `product16`, `carry`/`overflow`, `zero` flag, and `ticksExecuted`.
 * @throws `RangeError` When `a` or `b` is not an integer in `[0, 255]`.
 */
export function multiply8WithWireworld(
  a: number,
  b: number,
  stepFn: (grid: Grid, ticks: number) => Grid,
  circuits?: Partial<ArithmeticCircuits>,
): MultiplyResult {
  const multiplicand = assertUint8(a, 'multiplicand');
  const multiplier = assertUint8(b, 'multiplier');
  const stage = circuits?.multiplierStage ?? createMultiplierStage8();
  const adder8 = circuits?.adder8 ?? createRippleCarryAdder8();
  const zeroDetector = circuits?.zeroDetector8 ?? createZeroDetector8();

  let low = 0;
  let high = 0;
  let ticksExecuted = 0;

  for (let bit = 0; bit < 8; bit += 1) {
    const bitHigh = ((multiplier >> bit) & 1) === 1;
    const shifted16 = multiplicand << bit;
    const partialLow = shifted16 & 0xff;
    const partialHigh = (shifted16 >> 8) & 0xff;

    // Low 8-bit partial addition through Wireworld MultiplierStage8
    const lowInputs: string[] = [];
    collectByteInputNames('ACC', low, lowInputs);
    collectByteInputNames('P', partialLow, lowInputs);
    if (bitHigh) {
      lowInputs.push('BIT_EN');
    }

    const lowRun = runCircuitOnce(stage, lowInputs, stepFn);
    low = readByteProbes(lowRun.grid, lowRun.shiftedProbes, 'S');
    const lowCarry = isProbeHigh(lowRun.grid, lowRun.shiftedProbes.probes.get('COUT')!);
    ticksExecuted += stage.latencyTicks;

    // High 8-bit carry + upper partial accumulation through Wireworld Adder8
    if ((bitHigh && partialHigh !== 0) || lowCarry) {
      const highInputs: string[] = [];
      collectByteInputNames('A', high, highInputs);
      if (bitHigh) {
        collectByteInputNames('B', partialHigh, highInputs);
      }
      if (lowCarry) {
        highInputs.push('CIN');
      }
      const highRun = runCircuitOnce(adder8, highInputs, stepFn);
      high = readByteProbes(highRun.grid, highRun.shiftedProbes, 'S');
      ticksExecuted += adder8.latencyTicks;
    }
  }

  const product16 = (high << 8) | low;
  const zeroCheck = isZeroWithWireworld(low, stepFn, zeroDetector);
  ticksExecuted += zeroCheck.ticksExecuted;
  const overflow = high !== 0;

  return {
    product: low,
    product16,
    carry: overflow,
    overflow,
    zero: zeroCheck.zero,
    ticksExecuted,
  };
}

/**
 * Computes unsigned 8-bit division `dividend / divisor` using restoring trial subtraction
 * executed genuinely inside the Wireworld CA ({@link createZeroDetector8} + {@link createSubtractor8}).
 *
 * When `divisor === 0`, the Wireworld zero detector asserts `divideByZero: true` and returns
 * `quotient: 0, remainder: 0`.
 *
 * @param dividend - Unsigned 8-bit dividend (`0..255`).
 * @param divisor - Unsigned 8-bit divisor (`0..255`).
 * @param stepFn - Wireworld CA stepper (`stepGrid`).
 * @param circuits - Optional prebuilt arithmetic circuits for reuse.
 * @returns `quotient`, `remainder`, `divideByZero` flag, `zero` flag, and `ticksExecuted`.
 * @throws `RangeError` When `dividend` or `divisor` is not an integer in `[0, 255]`.
 */
export function divide8WithWireworld(
  dividend: number,
  divisor: number,
  stepFn: (grid: Grid, ticks: number) => Grid,
  circuits?: Partial<ArithmeticCircuits>,
): DivideResult {
  const num = assertUint8(dividend, 'dividend');
  const den = assertUint8(divisor, 'divisor');
  const zeroDetector = circuits?.zeroDetector8 ?? createZeroDetector8();

  const divZeroCheck = isZeroWithWireworld(den, stepFn, zeroDetector);
  let ticksExecuted = divZeroCheck.ticksExecuted;

  if (divZeroCheck.zero) {
    return {
      quotient: 0,
      remainder: 0,
      divideByZero: true,
      zero: true,
      ticksExecuted,
    };
  }

  const subtractor = circuits?.subtractor8 ?? createSubtractor8();
  let remainder = 0;
  let quotient = 0;

  for (let bit = 7; bit >= 0; bit -= 1) {
    const shiftedRem = ((remainder << 1) | ((num >> bit) & 1)) & 0xff;
    const subInputs = ['CLK'];
    collectByteInputNames('A', shiftedRem, subInputs);
    collectByteInputNames('B', den, subInputs);

    const subRun = runCircuitOnce(subtractor, subInputs, stepFn);
    const diff = readByteProbes(subRun.grid, subRun.shiftedProbes, 'D');
    const geq = isProbeHigh(subRun.grid, subRun.shiftedProbes.probes.get('COUT')!);
    ticksExecuted += subtractor.latencyTicks;

    if (geq) {
      quotient |= 1 << bit;
      remainder = diff;
    } else {
      remainder = shiftedRem;
    }
  }

  const qZeroCheck = isZeroWithWireworld(quotient, stepFn, zeroDetector);
  ticksExecuted += qZeroCheck.ticksExecuted;

  return {
    quotient,
    remainder,
    divideByZero: false,
    zero: qZeroCheck.zero,
    ticksExecuted,
  };
}
