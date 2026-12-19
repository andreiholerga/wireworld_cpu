import {
  type BuiltCircuit,
  CircuitBuilder,
  type Grid,
  stepGrid,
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
import {
  type ArithmeticCircuits,
  collectByteInputNames,
  createMultiplierStage8,
  createZeroDetector8,
  divide8WithWireworld,
  isZeroWithWireworld,
  multiply8WithWireworld,
  runCircuitOnce,
} from './alu.ts';
import {
  type GateCircuit,
  createAndGate,
  createNotGate,
  createOrGate,
  createXorGate,
  isProbeHigh,
} from './gates.ts';

/**
 * All arithmetic and bitwise logic opcodes supported by the Wireworld ALU and Execution Unit.
 */
export const ALU_OPCODES = ['ADD', 'SUB', 'MUL', 'DIV', 'AND', 'OR', 'XOR', 'NOT'] as const;

/**
 * Union type of all valid {@link ALU_OPCODES}.
 */
export type AluOpcode = (typeof ALU_OPCODES)[number];

/**
 * Validated general-purpose register index (`R0`–`R3`).
 */
export type RegisterIndex = 0 | 1 | 2 | 3;

/**
 * Bitwise logic sub-opcodes supported by {@link createLogicUnit8}.
 */
export type LogicOpcode = 'AND' | 'OR' | 'XOR' | 'NOT';

/**
 * Compiled 8-bit Wireworld bitwise logic circuit.
 */
export interface LogicUnitCircuit extends BuiltCircuit {
  readonly kind: 'and8' | 'or8' | 'xor8' | 'not8';
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  readonly latencyTicks: number;
}

/**
 * Processor status flags produced by the Wireworld ALU.
 */
export interface AluFlags {
  /** Zero flag (`Z`): `true` when the 8-bit result equals `0` (verified by {@link createZeroDetector8}). */
  readonly zero: boolean;
  /** Carry / Borrow-not / Unsigned overflow flag (`C`). */
  readonly carry: boolean;
  /** Negative / Sign flag (`N`): `true` when bit 7 of the 8-bit result is `1`. */
  readonly negative: boolean;
  /** Overflow flag (`V`): signed 8-bit overflow on `ADD`/`SUB`, or `product > 255` on `MUL`. */
  readonly overflow: boolean;
  /** Divide-by-zero trap flag (`DZ`): `true` when `DIV` is invoked with divisor `0`. */
  readonly divideByZero: boolean;
}

/**
 * Result of executing one ALU operation inside the Wireworld cellular automaton.
 */
export interface AluResult {
  readonly opcode: AluOpcode;
  readonly result: number;
  readonly remainder: number;
  readonly highByte: number;
  readonly flags: AluFlags;
  readonly ticksExecuted: number;
  readonly lastGrid: Grid;
}

/**
 * Complete bundle of reusable Wireworld CA circuits backing {@link ExecutionUnit}.
 */
export interface AluCircuitBundle extends ArithmeticCircuits {
  readonly and8: LogicUnitCircuit;
  readonly or8: LogicUnitCircuit;
  readonly xor8: LogicUnitCircuit;
  readonly not8: LogicUnitCircuit;
}

const BINARY_LOGIC_SPECS: Readonly<
  Record<
    Exclude<LogicOpcode, 'NOT'>,
    { readonly kind: 'and8' | 'or8' | 'xor8'; readonly stride: number; readonly region: string; readonly factory: () => GateCircuit }
  >
> = {
  AND: { kind: 'and8', stride: 22, region: 'AND8', factory: createAndGate },
  OR: { kind: 'or8', stride: 9, region: 'OR8', factory: createOrGate },
  XOR: { kind: 'xor8', stride: 9, region: 'XOR8', factory: createXorGate },
};

/**
 * Checks whether a string is a valid {@link AluOpcode}.
 */
export function isValidAluOpcode(value: string): value is AluOpcode {
  return (ALU_OPCODES as readonly string[]).includes(value);
}

/**
 * Validates that `opcode` is a supported {@link AluOpcode}.
 *
 * @param opcode - Candidate ALU opcode string.
 * @returns Validated {@link AluOpcode}.
 * @throws `Error` When `opcode` is not recognized.
 */
export function assertValidAluOpcode(opcode: string): AluOpcode {
  if (!isValidAluOpcode(opcode)) {
    throw new Error(
      `Invalid ALU opcode "${opcode}": expected one of ${ALU_OPCODES.join(', ')}.`,
    );
  }
  return opcode;
}

/**
 * Validates that `index` is a legal general-purpose register index (`0..3`).
 *
 * @param index - Register index candidate.
 * @returns Validated {@link RegisterIndex}.
 * @throws `RangeError` When `index` is not an integer in `[0, 3]`.
 */
export function assertRegisterIndex(index: number): RegisterIndex {
  if (!Number.isInteger(index) || index < 0 || index > 3) {
    throw new RangeError(`Invalid register index: expected integer in [0, 3], got ${String(index)}.`);
  }
  return index as RegisterIndex;
}

/**
 * Builds an 8-bit Wireworld bitwise logic circuit (`AND`, `OR`, `XOR`, or `NOT`)
 * by composing eight genuine Wireworld gate primitives in parallel.
 *
 * @param opcode - Bitwise logic operation (`'AND' | 'OR' | 'XOR' | 'NOT'`).
 * @returns Compiled {@link LogicUnitCircuit} with inputs `A0..A7` (plus `B0..B7` or `CLK`) and `OUT0..OUT7`.
 * @throws `Error` When `opcode` is not a valid {@link LogicOpcode}.
 */
export function createLogicUnit8(opcode: LogicOpcode): LogicUnitCircuit {
  if (opcode === 'NOT') {
    const notGate = createNotGate();
    const xA = 66;
    const xNot = 154;
    const width = xNot + notGate.grid.width;
    const height = 128;
    const builder = new CircuitBuilder(width, height);

    builder.drawSegment(0, 63, 4, 63);
    splitVerticalSymmetric(builder, 4, 63, 32, 6);
    splitVerticalSymmetric(builder, 6, 31, 16, 8);
    splitVerticalSymmetric(builder, 6, 95, 16, 8);
    for (const midY of [15, 47, 79, 111]) {
      splitVerticalSymmetric(builder, 8, midY, 8, 64);
    }

    const inputNames: string[] = [];
    const outputNames: string[] = [];
    const maxDelayWidth = xNot - 1 - xA - 20;

    for (let i = 0; i < 8; i += 1) {
      const yi = i * 16;
      builder.stampGrid(notGate.grid, xNot, yi, { transparentEmpty: true });
      builder.drawSegment(65, yi + 7, xNot - 1, yi + 7);
      drawSerpentineDelay(builder, xA, xNot - 1, yi + 1, yi + 1, 116, maxDelayWidth);

      builder.addProbe(`A${i}`, xA, yi + 1, 'input');
      builder.addProbe(`OUT${i}`, xNot + 16, yi + 7, 'output');
      inputNames.push(`A${i}`);
      outputNames.push(`OUT${i}`);
    }

    builder.addProbe('CLK', 0, 63, 'input');
    inputNames.push('CLK');
    builder.addRegion('NOT8', 0, 0, width, height);

    return {
      ...builder.build(),
      kind: 'not8',
      inputNames,
      outputNames,
      latencyTicks: 224,
    };
  }

  const spec = BINARY_LOGIC_SPECS[opcode];
  if (!spec) {
    throw new Error(`Invalid logic opcode "${String(opcode)}": expected AND, OR, XOR, or NOT.`);
  }

  const gate = spec.factory();
  const width = gate.grid.width;
  const height = 7 * spec.stride + gate.grid.height;
  const builder = new CircuitBuilder(width, height);
  const inputNames: string[] = [];
  const outputNames: string[] = [];

  const aBase = gate.probes.get('A')!;
  const bBase = gate.probes.get('B')!;
  const outBase = gate.probes.get('OUT')!;

  for (let i = 0; i < 8; i += 1) {
    const yi = i * spec.stride;
    builder.stampGrid(gate.grid, 0, yi, { transparentEmpty: true });
    builder.addProbe(`A${i}`, aBase.x, yi + aBase.y, 'input');
    builder.addProbe(`B${i}`, bBase.x, yi + bBase.y, 'input');
    builder.addProbe(`OUT${i}`, outBase.x, yi + outBase.y, 'output');
    inputNames.push(`A${i}`, `B${i}`);
    outputNames.push(`OUT${i}`);
  }

  builder.addRegion(spec.region, 0, 0, width, height);

  return {
    ...builder.build(),
    kind: spec.kind,
    inputNames,
    outputNames,
    latencyTicks: gate.latencyTicks,
  };
}

/**
 * Instantiates the complete reusable bundle of Wireworld ALU CA circuits.
 */
export function createAluCircuitBundle(): AluCircuitBundle {
  return {
    adder8: createRippleCarryAdder8(),
    subtractor8: createSubtractor8(),
    multiplierStage: createMultiplierStage8(),
    zeroDetector8: createZeroDetector8(),
    and8: createLogicUnit8('AND'),
    or8: createLogicUnit8('OR'),
    xor8: createLogicUnit8('XOR'),
    not8: createLogicUnit8('NOT'),
  };
}

/**
 * Stateful Wireworld **Execution Unit (`EU`)** managing the 8-bit ALU (`+`, `-`, `*`, `/`,
 * `AND`, `OR`, `XOR`, `NOT`), Accumulator (`AC`), General-Purpose Registers (`R0`–`R3`),
 * and Processor Status Flags (`Z`, `C`, `N`, `V`, `DZ`).
 */
export class ExecutionUnit {
  private readonly circuits: AluCircuitBundle;
  private readonly stepFn: (grid: Grid, ticks: number) => Grid;
  private readonly registers: [number, number, number, number] = [0, 0, 0, 0];
  private ac = 0;
  private currentFlags: AluFlags = {
    zero: true,
    carry: false,
    negative: false,
    overflow: false,
    divideByZero: false,
  };
  private ticks = 0;
  private latestGrid: Grid;

  /**
   * Creates an Execution Unit backed by genuine Wireworld CA circuits.
   *
   * @param circuits - Optional prebuilt {@link AluCircuitBundle} to share across units.
   * @param stepFn - Wireworld CA stepper (defaults to {@link stepGrid}).
   */
  public constructor(
    circuits: AluCircuitBundle = createAluCircuitBundle(),
    stepFn: (grid: Grid, ticks: number) => Grid = stepGrid,
  ) {
    this.circuits = circuits;
    this.stepFn = stepFn;
    this.latestGrid = circuits.zeroDetector8.grid.clone();
  }

  /** Current Accumulator (`AC`) byte (`0..255`). */
  public get accumulator(): number {
    return this.ac;
  }

  /** Current status flags latched from the latest ALU execution. */
  public get flags(): AluFlags {
    return this.currentFlags;
  }

  /** Cumulative Wireworld CA ticks executed by this Execution Unit. */
  public get totalTicksExecuted(): number {
    return this.ticks;
  }

  /** Most recent Wireworld CA grid produced by an ALU operation. */
  public get lastCircuitGrid(): Grid {
    return this.latestGrid;
  }

  /** Exposed ALU circuit bundle for inspection or CPU wiring. */
  public get circuitBundle(): AluCircuitBundle {
    return this.circuits;
  }

  /**
   * Sets the Accumulator (`AC`) register value.
   *
   * @param value - Unsigned 8-bit integer (`0..255`).
   * @throws `RangeError` When `value` is not in `[0, 255]`.
   */
  public setAccumulator(value: number): void {
    this.ac = assertUint8(value, 'accumulator');
  }

  /**
   * Reads general-purpose register `R[index]`.
   *
   * @param index - Register index (`0..3`).
   * @returns Unsigned 8-bit value (`0..255`).
   * @throws `RangeError` When `index` is out of `[0, 3]`.
   */
  public getRegister(index: RegisterIndex): number {
    return this.registers[assertRegisterIndex(index)];
  }

  /**
   * Writes an unsigned 8-bit value into general-purpose register `R[index]`.
   *
   * @param index - Register index (`0..3`).
   * @param value - Unsigned 8-bit value (`0..255`).
   * @throws `RangeError` When `index` or `value` is out of range.
   */
  public setRegister(index: RegisterIndex, value: number): void {
    const regIdx = assertRegisterIndex(index);
    this.registers[regIdx] = assertUint8(value, `R${regIdx}`);
  }

  /**
   * Returns a snapshot tuple `[R0, R1, R2, R3]`.
   */
  public getRegistersSnapshot(): readonly [number, number, number, number] {
    return [this.registers[0], this.registers[1], this.registers[2], this.registers[3]];
  }

  /**
   * Resets `AC`, `R0..R3`, status flags, and cumulative tick count to initial state.
   */
  public reset(): void {
    this.ac = 0;
    this.registers[0] = 0;
    this.registers[1] = 0;
    this.registers[2] = 0;
    this.registers[3] = 0;
    this.currentFlags = {
      zero: true,
      carry: false,
      negative: false,
      overflow: false,
      divideByZero: false,
    };
    this.ticks = 0;
    this.latestGrid = this.circuits.zeroDetector8.grid.clone();
  }

  /**
   * Executes one ALU instruction genuinely inside the 4-state Wireworld CA, updates
   * `AC` and `FLAGS`, and returns the full {@link AluResult}.
   *
   * @param opcode - ALU operation (`ADD`, `SUB`, `MUL`, `DIV`, `AND`, `OR`, `XOR`, `NOT`).
   * @param operandA - First 8-bit unsigned operand (`0..255`).
   * @param operandB - Second 8-bit unsigned operand (`0..255`, ignored for `NOT`, defaults to `0`).
   * @returns Full {@link AluResult} including status flags and Wireworld tick count.
   * @throws `Error` When `opcode` is invalid.
   * @throws `RangeError` When `operandA` or `operandB` is not an integer in `[0, 255]`.
   */
  public execute(opcode: AluOpcode, operandA: number, operandB = 0): AluResult {
    const op = assertValidAluOpcode(opcode);
    const a = assertUint8(operandA, 'operandA');
    const b = assertUint8(operandB, 'operandB');

    let result = 0;
    let remainder = 0;
    let highByte = 0;
    let carry = false;
    let overflow = false;
    let divideByZero = false;
    let zero = false;
    let ticksExecuted = 0;
    let lastGrid = this.latestGrid;

    if (op === 'ADD') {
      const inputs: string[] = [];
      collectByteInputNames('A', a, inputs);
      collectByteInputNames('B', b, inputs);
      const run = runCircuitOnce(this.circuits.adder8 as AdderCircuit, inputs, this.stepFn);
      result = readByteProbes(run.grid, run.shiftedProbes, 'S');
      carry = isProbeHigh(run.grid, run.shiftedProbes.probes.get('COUT')!);
      overflow = ((a ^ result) & (b ^ result) & 0x80) !== 0;
      const zCheck = isZeroWithWireworld(result, this.stepFn, this.circuits.zeroDetector8);
      zero = zCheck.zero;
      ticksExecuted = this.circuits.adder8.latencyTicks + zCheck.ticksExecuted;
      lastGrid = run.grid;
    } else if (op === 'SUB') {
      const inputs = ['CLK'];
      collectByteInputNames('A', a, inputs);
      collectByteInputNames('B', b, inputs);
      const run = runCircuitOnce(this.circuits.subtractor8, inputs, this.stepFn);
      result = readByteProbes(run.grid, run.shiftedProbes, 'D');
      carry = isProbeHigh(run.grid, run.shiftedProbes.probes.get('COUT')!);
      overflow = ((a ^ b) & (a ^ result) & 0x80) !== 0;
      const zCheck = isZeroWithWireworld(result, this.stepFn, this.circuits.zeroDetector8);
      zero = zCheck.zero;
      ticksExecuted = this.circuits.subtractor8.latencyTicks + zCheck.ticksExecuted;
      lastGrid = run.grid;
    } else if (op === 'MUL') {
      const mul = multiply8WithWireworld(a, b, this.stepFn, this.circuits);
      result = mul.product;
      highByte = mul.product16 >> 8;
      carry = mul.carry;
      overflow = mul.overflow;
      zero = mul.zero;
      ticksExecuted = mul.ticksExecuted;
      lastGrid = this.circuits.multiplierStage.grid;
    } else if (op === 'DIV') {
      const div = divide8WithWireworld(a, b, this.stepFn, this.circuits);
      result = div.quotient;
      remainder = div.remainder;
      divideByZero = div.divideByZero;
      zero = div.zero;
      ticksExecuted = div.ticksExecuted;
      lastGrid = div.divideByZero ? this.circuits.zeroDetector8.grid : this.circuits.subtractor8.grid;
    } else if (op === 'NOT') {
      const inputs = ['CLK'];
      collectByteInputNames('A', a, inputs);
      const run = runCircuitOnce(this.circuits.not8, inputs, this.stepFn);
      result = readByteProbes(run.grid, run.shiftedProbes, 'OUT');
      const zCheck = isZeroWithWireworld(result, this.stepFn, this.circuits.zeroDetector8);
      zero = zCheck.zero;
      ticksExecuted = this.circuits.not8.latencyTicks + zCheck.ticksExecuted;
      lastGrid = run.grid;
    } else {
      const logicCircuit =
        op === 'AND'
          ? this.circuits.and8
          : op === 'OR'
            ? this.circuits.or8
            : this.circuits.xor8;
      const inputs: string[] = [];
      collectByteInputNames('A', a, inputs);
      collectByteInputNames('B', b, inputs);
      const run = runCircuitOnce(logicCircuit, inputs, this.stepFn);
      result = readByteProbes(run.grid, run.shiftedProbes, 'OUT');
      const zCheck = isZeroWithWireworld(result, this.stepFn, this.circuits.zeroDetector8);
      zero = zCheck.zero;
      ticksExecuted = logicCircuit.latencyTicks + zCheck.ticksExecuted;
      lastGrid = run.grid;
    }

    const flags: AluFlags = {
      zero,
      carry,
      negative: (result & 0x80) !== 0,
      overflow,
      divideByZero,
    };

    this.ac = result;
    this.currentFlags = flags;
    this.ticks += ticksExecuted;
    this.latestGrid = lastGrid;

    return {
      opcode: op,
      result,
      remainder,
      highByte,
      flags,
      ticksExecuted,
      lastGrid,
    };
  }

  /**
   * Executes an ALU operation reading `R[destReg]` and `R[srcReg]` and storing the result
   * back into `R[destReg]` (leaving `R[destReg]` unchanged if `divideByZero` traps).
   *
   * @param opcode - ALU operation to execute.
   * @param destReg - Destination (and left-hand operand) register index `0..3`.
   * @param srcReg - Source (right-hand operand) register index `0..3`.
   * @returns Full {@link AluResult}.
   * @throws `Error` When `opcode` is invalid.
   * @throws `RangeError` When `destReg` or `srcReg` is out of `[0, 3]`.
   */
  public executeRegisterOp(
    opcode: AluOpcode,
    destReg: RegisterIndex,
    srcReg: RegisterIndex,
  ): AluResult {
    const dst = assertRegisterIndex(destReg);
    const src = assertRegisterIndex(srcReg);
    const aluResult = this.execute(opcode, this.registers[dst], this.registers[src]);
    if (!aluResult.flags.divideByZero) {
      this.registers[dst] = aluResult.result;
    }
    return aluResult;
  }
}
