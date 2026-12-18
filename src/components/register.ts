import {
  type BuiltCircuit,
  CellState,
  CircuitBuilder,
  type Grid,
  type WireworldSimulator,
} from '../core/index.ts';
import {
  assertUint8,
  createWireCrossover,
  drawSerpentineDelay,
  readByteProbes,
  splitVerticalSymmetric,
} from './adders.ts';
import { createAndGate, createNotGate, createOrGate, isProbeHigh } from './gates.ts';

/**
 * Circulation period (in Wireworld ticks) of each 1-bit electron storage loop.
 */
export const REGISTER_LOOP_PERIOD = 147;

/**
 * Ticks from pulsing `RE` on {@link createRegisterBit} to observing `OUT`.
 */
export const REGISTER_BIT_READ_LATENCY = 128;

/**
 * Ticks from pulsing `RE` at cycle start on {@link createRegister8} to observing `OUT0..OUT7`.
 */
export const REGISTER_8_READ_LATENCY = 2527;

/**
 * Compiled Wireworld clocked electron-loop storage circuit with cycle and latency metadata.
 */
export interface RegisterCircuit extends BuiltCircuit {
  /** Component kind identifier (`'register-bit'` or `'register8'`). */
  readonly kind: 'register-bit' | 'register8';
  /** Ordered input probe names (`D`/`D0..D7`, `WE`, `RE`). */
  readonly inputNames: readonly string[];
  /** Ordered output probe names (`OUT`/`OUT0..OUT7`). */
  readonly outputNames: readonly string[];
  /** Internal loop observation probe names (`Q` or `Q0..Q7`). */
  readonly loopProbeNames: readonly string[];
  /** Circulation period of the electron storage loop(s) in ticks. */
  readonly loopPeriodTicks: number;
  /** Propagation delay in ticks from pulsing `RE` to observing `OUT`. */
  readonly readLatencyTicks: number;
}

/**
 * Control signals applied during a single register clock cycle.
 */
export interface RegisterCycleInputs {
  /** Optional 8-bit unsigned data value (`0..255`) placed on `D0..D7`. */
  readonly data?: number;
  /** When `true`, pulses Write Enable (`WE`) to load `data` into the register loops. */
  readonly writeEnable?: boolean;
  /** When `true`, pulses Read Enable (`RE`) to gate stored loop contents onto `OUT0..OUT7`. */
  readonly readEnable?: boolean;
}

const RIGHT_DIODE_ASCII = ['....##....', '#####.####', '....##....'].join('\n');

/**
 * Builds a single-bit clocked Wireworld register cell implementing
 * `Q_next = (D AND WE) OR (Q AND NOT WE)` and `OUT = Q AND RE` using an orbiting
 * electron loop of period {@link REGISTER_LOOP_PERIOD} (`147` ticks).
 *
 * @returns Compiled {@link RegisterCircuit} with inputs `['D', 'WE', 'RE']`, loop probe `'Q'`, and output `'OUT'`.
 */
export function createRegisterBit(): RegisterCircuit {
  const andGate = createAndGate();
  const notGate = createNotGate();
  const orGate = createOrGate();
  const builder = new CircuitBuilder(116, 46);

  builder
    // D -> diode -> AND_W.B (top)
    .stampAscii(RIGHT_DIODE_ASCII, 0, 1)
    .drawSegment(10, 2, 19, 2)
    .stampGrid(andGate.grid, 20, 1, { transparentEmpty: true })
    // WE -> diode -> splits to AND_W.A and NOT_HOLD.A (both 10 ticks)
    .stampAscii(RIGHT_DIODE_ASCII, 0, 12)
    .setCell(10, 13, CellState.Conductor)
    .drawSegment(11, 13, 19, 13)
    .stampGrid(notGate.grid, 20, 22, { transparentEmpty: true })
    .drawSegment(11, 14, 19, 22)
    // OR combines (D AND WE) and delayed (Q AND NOT WE) into Q_next
    .stampGrid(orGate.grid, 58, 17, { transparentEmpty: true })
    .drawSegment(52, 14, 53, 14)
    .drawSegment(54, 15, 57, 18)
    // +4 tick delay on NOT_HOLD.OUT to match AND_W latency
    .drawSegment(37, 29, 38, 29)
    .setCell(39, 30, CellState.Conductor)
    .setCell(38, 31, CellState.Conductor)
    .setCell(37, 32, CellState.Conductor)
    .setCell(38, 33, CellState.Conductor)
    .drawSegment(39, 33, 46, 33)
    .drawSegment(47, 32, 57, 22)
    // Electron storage loop return from OR.OUT (73,20) around y=35 back to NOT_HOLD.CLK (20,29)
    .setCell(74, 20, CellState.Conductor)
    .drawSegment(75, 20, 81, 20)
    .drawSegment(75, 21, 75, 35)
    .drawSegment(74, 35, 15, 35)
    .drawSegment(14, 34, 14, 30)
    .drawSegment(15, 29, 19, 29)
    // Read gate AND_R(Q, RE) -> OUT (113, 32); RE delayed +8 ticks via octagon
    .stampGrid(andGate.grid, 82, 19, { transparentEmpty: true })
    .drawSegment(0, 38, 10, 38)
    .drawSegment(11, 39, 11, 43)
    .drawSegment(12, 44, 15, 44)
    .drawSegment(16, 43, 16, 39)
    .drawSegment(17, 38, 75, 38)
    .drawSegment(76, 37, 81, 32)
    .addProbe('D', 0, 2, 'input')
    .addProbe('WE', 0, 13, 'input')
    .addProbe('RE', 0, 38, 'input')
    .addProbe('Q', 73, 20, 'internal')
    .addProbe('OUT', 113, 32, 'output')
    .addRegion('REGISTER_BIT', 0, 0, 116, 46);

  return {
    ...builder.build(),
    kind: 'register-bit',
    inputNames: ['D', 'WE', 'RE'],
    outputNames: ['OUT'],
    loopProbeNames: ['Q'],
    loopPeriodTicks: REGISTER_LOOP_PERIOD,
    readLatencyTicks: REGISTER_BIT_READ_LATENCY,
  };
}

/**
 * Builds a genuine **8-bit Wireworld Register** composed of eight clocked {@link createRegisterBit}
 * storage loops, a symmetric binary H-tree for `WE`, a planar {@link createWireCrossover} ladder
 * for `RE`, and equalized serpentine delay lines for `D0..D7` and `RE0..RE7`.
 *
 * All operations are phase-locked to multiples of {@link REGISTER_LOOP_PERIOD} (`147` ticks).
 *
 * @returns Compiled {@link RegisterCircuit} with inputs `D0..D7`, `WE`, `RE` and outputs `OUT0..OUT7`.
 */
export function createRegister8(): RegisterCircuit {
  const regBit = createRegisterBit();
  const crossover = createWireCrossover();

  const yTop = 12;
  const bitStride = 52;
  const xCross = 235;
  const xD = 304;
  const xReg = 900;
  const height = yTop + 7 * bitStride + 50;
  const width = xReg + regBit.grid.width + 2;

  const builder = new CircuitBuilder(width, height);

  // WE symmetric H-tree from (0, 207) to (228, yTop + 52*i + 13)
  builder.drawSegment(0, 207, 4, 207);
  splitVerticalSymmetric(builder, 4, 207, 104, 8);
  splitVerticalSymmetric(builder, 8, 103, 52, 12);
  splitVerticalSymmetric(builder, 8, 311, 52, 12);
  for (const midY of [51, 155, 259, 363]) {
    splitVerticalSymmetric(builder, 12, midY, 26, 228);
  }

  // RE enters at (0, 2) with +300 tick pre-delay so it enters Cross[0..7] well after WE clears
  builder.drawSegment(0, 2, 10, 2);
  drawSerpentineDelay(builder, 10, 231, 2, 2, 300, 201);
  builder.drawSegment(232, 3, 232, 12).drawSegment(233, 13, 235, 15);

  const inputNames: string[] = [];
  const outputNames: string[] = [];
  const loopProbeNames: string[] = [];

  for (let i = 0; i < 8; i += 1) {
    const yi = yTop + i * bitStride;
    builder.stampGrid(regBit.grid, xReg, yi, { transparentEmpty: true });

    // Crossover swaps RE (top) and WE[i] (bot) cleanly without collisions
    builder.drawSegment(229, yi + 13, xCross - 1, yi + 13);
    builder.stampGrid(crossover.grid, xCross, yi + 1, { transparentEmpty: true });
    builder
      .drawSegment(xCross + 52, yi + 5, xCross + 60, yi + 5)
      .drawSegment(xCross + 61, yi + 6, xCross + 68, yi + 13)
      .drawSegment(xCross + 69, yi + 13, xReg, yi + 13);

    // 2-row-separated split for RE tap (top) and RE cascade (bottom)
    builder.setCell(xCross + 52, yi + 12, CellState.Conductor);
    builder.drawSegment(xCross + 53, yi + 12, xCross + 55, yi + 12);
    builder.drawSegment(xCross + 56, yi + 13, xCross + 81, yi + 38);

    const maxReWidth = xReg - 1 - (xCross + 81) - 20;
    drawSerpentineDelay(builder, xCross + 81, xReg - 1, yi + 38, yi + 38, 1190 - 146 * i, maxReWidth);

    const maxDWidth = xReg - 1 - xD - 20;
    drawSerpentineDelay(builder, xD, xReg - 1, yi + 2, yi + 2, 480, maxDWidth);

    if (i < 7) {
      builder
        .drawSegment(xCross + 52, yi + 14, xCross + 52, yi + 47)
        .setCell(xCross + 51, yi + 48, CellState.Conductor)
        .drawSegment(xCross + 50, yi + 48, xCross - 2, yi + 48)
        .drawSegment(xCross - 3, yi + 49, xCross - 3, yi + bitStride)
        .drawSegment(xCross - 2, yi + bitStride + 1, xCross - 1, yi + bitStride + 2);
    }

    builder.addProbe(`D${i}`, xD, yi + 2, 'input');
    builder.addProbe(`Q${i}`, xReg + 73, yi + 20, 'internal');
    builder.addProbe(`OUT${i}`, xReg + 113, yi + 32, 'output');
    inputNames.push(`D${i}`);
    loopProbeNames.push(`Q${i}`);
    outputNames.push(`OUT${i}`);
  }

  builder.addProbe('WE', 0, 207, 'input');
  builder.addProbe('RE', 0, 2, 'input');
  inputNames.push('WE', 'RE');
  builder.addRegion('REGISTER8', 0, 0, width, height);

  return {
    ...builder.build(),
    kind: 'register8',
    inputNames,
    outputNames,
    loopProbeNames,
    loopPeriodTicks: REGISTER_LOOP_PERIOD,
    readLatencyTicks: REGISTER_8_READ_LATENCY,
  };
}

/**
 * Injects a pulse (`ElectronTail` at `probe.x`, `ElectronHead` at `probe.x + 1`) on `grid`.
 */
function injectProbePulse(grid: Grid, circuit: RegisterCircuit, probeName: string): void {
  const probe = circuit.probes.get(probeName)!;
  grid.set(probe.x, probe.y, CellState.ElectronTail);
  grid.set(probe.x + 1, probe.y, CellState.ElectronHead);
}

/**
 * Drives one clock cycle's input pulses (`data`, `WE`, `RE`) onto a running {@link WireworldSimulator}
 * hosting {@link createRegister8}.
 *
 * @param simulator - Active simulator initialized with a `createRegister8()` grid.
 * @param circuit - Matching {@link RegisterCircuit} descriptor (`kind === 'register8'`).
 * @param inputs - Cycle control and 8-bit data values.
 * @throws `Error` When `circuit.kind !== 'register8'` or grid dimensions do not match.
 * @throws `RangeError` When `inputs.data` is not an integer in `[0, 255]`.
 */
export function pulseRegister8(
  simulator: WireworldSimulator,
  circuit: RegisterCircuit,
  inputs: RegisterCycleInputs,
): void {
  if (circuit.kind !== 'register8') {
    throw new Error(`pulseRegister8 requires a "register8" circuit, got "${circuit.kind}".`);
  }
  if (simulator.width !== circuit.grid.width || simulator.height !== circuit.grid.height) {
    throw new RangeError(
      `Simulator dimension mismatch: expected ${circuit.grid.width}x${circuit.grid.height}, got ${simulator.width}x${simulator.height}.`,
    );
  }

  if (inputs.data !== undefined) {
    const byte = assertUint8(inputs.data, 'register data');
    for (let i = 0; i < 8; i += 1) {
      if ((byte >> i) & 1) {
        injectProbePulse(simulator.current, circuit, `D${i}`);
      }
    }
  }
  if (inputs.writeEnable) {
    injectProbePulse(simulator.current, circuit, 'WE');
  }
  if (inputs.readEnable) {
    injectProbePulse(simulator.current, circuit, 'RE');
  }
}

/**
 * Reads the current 8-bit output bus (`OUT0..OUT7`) from a simulated {@link createRegister8} grid.
 *
 * @param grid - Simulated Wireworld grid.
 * @param circuit - Matching {@link RegisterCircuit} descriptor.
 * @returns Unsigned 8-bit integer (`0..255`).
 * @throws `Error` When any `OUT0..OUT7` probe is missing.
 */
export function readRegister8Outputs(grid: Grid, circuit: RegisterCircuit): number {
  return readByteProbes(grid, circuit, 'OUT');
}

/**
 * Checks whether a single-bit loop probe on {@link createRegisterBit} currently holds an electron head.
 */
export function isRegisterBitOutputHigh(grid: Grid, circuit: RegisterCircuit): boolean {
  return isProbeHigh(grid, circuit.probes.get('OUT')!);
}
