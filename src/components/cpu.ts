import { type BuiltCircuit, CellState, CircuitBuilder } from '../core/index.ts';
import { assertUint8 } from './adders.ts';
import {
  type AluFlags,
  type AluOpcode,
  type AluResult,
  ExecutionUnit,
  type RegisterIndex,
  assertRegisterIndex,
} from './eu.ts';
import { createClockGenerator, createNotGate, createXorGate } from './gates.ts';
import {
  type BiuCircuitBundle,
  type BusTransferRecord,
  BusInterfaceUnit,
  DEFAULT_RAM_SIZE,
  RamBank,
  WireworldRegister8,
} from './memory.ts';
import { createRegister8, createRegisterBit } from './register.ts';

/**
 * Complete 16-instruction Von Neumann opcode table indexed by 4-bit nibble (`0x0..0xF`).
 */
export const CPU_MNEMONICS = [
  'NOP',
  'LOAD',
  'MOV_RM',
  'MOV_MR',
  'MOV_RR',
  'ADD',
  'SUB',
  'MUL',
  'DIV',
  'AND',
  'OR',
  'XOR',
  'NOT',
  'JMP',
  'JZ',
  'HLT',
] as const;

/**
 * Supported Von Neumann CPU instruction mnemonic.
 */
export type CpuMnemonic = (typeof CPU_MNEMONICS)[number];

/**
 * Execution phase inside the Fetch–Decode–Execute cycle.
 */
export type CpuPhase = 'IDLE' | 'FETCH' | 'DECODE' | 'EXECUTE' | 'HALTED';

/**
 * Decoded 2-byte Von Neumann instruction (`[opcodeByte, operandByte]`).
 */
export interface CpuInstruction {
  readonly mnemonic: CpuMnemonic;
  readonly opcode: number;
  readonly destReg: RegisterIndex;
  readonly srcReg: RegisterIndex;
  readonly operand: number;
}

/**
 * Complete observable state snapshot of {@link VonNeumannCpu}.
 */
export interface CpuSnapshot {
  readonly pc: number;
  readonly cir: number;
  readonly ac: number;
  readonly mar: number;
  readonly mdr: number;
  readonly registers: readonly [number, number, number, number];
  readonly flags: AluFlags;
  readonly phase: CpuPhase;
  readonly halted: boolean;
  readonly cycleCount: number;
  readonly totalTicksExecuted: number;
  readonly lastInstruction: CpuInstruction | null;
  readonly busTransfer: BusTransferRecord;
}

/**
 * Result produced by one {@link VonNeumannCpu.stepInstruction} cycle.
 */
export interface CpuStepResult {
  readonly executed: boolean;
  readonly phases: readonly CpuPhase[];
  readonly instruction: CpuInstruction | null;
  readonly aluResult: AluResult | null;
  readonly ticksExecuted: number;
  readonly snapshot: CpuSnapshot;
}

/**
 * Aggregate result produced by {@link VonNeumannCpu.run}.
 */
export interface CpuRunResult {
  readonly halted: boolean;
  readonly cyclesExecuted: number;
  readonly totalTicksExecuted: number;
  readonly snapshot: CpuSnapshot;
}

/**
 * Input specification accepted by {@link encodeInstruction}.
 */
export interface InstructionInput {
  readonly mnemonic: CpuMnemonic;
  readonly destReg?: number;
  readonly srcReg?: number;
  readonly operand?: number;
}

const MNEMONIC_TO_OPCODE: ReadonlyMap<CpuMnemonic, number> = new Map(
  CPU_MNEMONICS.map((name, idx) => [name, idx]),
);

const ALU_MNEMONIC_SET: ReadonlySet<CpuMnemonic> = new Set([
  'ADD',
  'SUB',
  'MUL',
  'DIV',
  'AND',
  'OR',
  'XOR',
  'NOT',
]);

/**
 * Encodes a symbolic instruction into two unsigned machine-code bytes `[opcodeByte, operandByte]`.
 *
 * Byte 0 layout: `(opcode << 4) | (destReg << 2) | srcReg`.
 * Byte 1 layout: 8-bit immediate value or RAM/jump address (`0..255`).
 *
 * @param input - Symbolic instruction specification.
 * @returns Fixed 2-byte machine-code pair `[opcodeByte, operandByte]`.
 * @throws `Error` When `input.mnemonic` is unknown.
 * @throws `RangeError` When register indices or operand are out of range.
 */
export function encodeInstruction(input: InstructionInput): readonly [number, number] {
  const opcode = MNEMONIC_TO_OPCODE.get(input.mnemonic);
  if (opcode === undefined) {
    throw new Error(
      `Invalid CPU mnemonic "${String(input.mnemonic)}": expected one of ${CPU_MNEMONICS.join(', ')}.`,
    );
  }
  const dest = assertRegisterIndex(input.destReg ?? 0);
  const src = assertRegisterIndex(input.srcReg ?? 0);
  const operand = assertUint8(input.operand ?? 0, `${input.mnemonic} operand`);
  const opcodeByte = (opcode << 4) | (dest << 2) | src;
  return [opcodeByte, operand];
}

/**
 * Decodes two machine-code bytes `[opcodeByte, operandByte]` into a {@link CpuInstruction}.
 *
 * @param opcodeByte - First instruction byte (`0..255`).
 * @param operandByte - Second instruction byte (`0..255`).
 * @returns Structured {@link CpuInstruction}.
 * @throws `RangeError` When either byte is not an integer in `[0, 255]`.
 */
export function decodeInstruction(opcodeByte: number, operandByte: number): CpuInstruction {
  const validOp = assertUint8(opcodeByte, 'opcode byte');
  const validArg = assertUint8(operandByte, 'operand byte');
  const opcode = (validOp >> 4) & 0x0f;
  const destReg = ((validOp >> 2) & 0x03) as RegisterIndex;
  const srcReg = (validOp & 0x03) as RegisterIndex;
  return {
    mnemonic: CPU_MNEMONICS[opcode]!,
    opcode,
    destReg,
    srcReg,
    operand: validArg,
  };
}

/**
 * Builds a live composite Wireworld CA architectural floorplan containing labeled
 * subsystem regions (`REGISTERS`, `BIU`, `RAM`, `ALU`, `EU`) for visualization and zoom shortcuts.
 *
 * @returns Compiled {@link BuiltCircuit} with all five Von Neumann architectural regions.
 */
export function createCpuFloorplan(): BuiltCircuit {
  const builder = new CircuitBuilder(280, 120);
  const clock = createClockGenerator(12);
  const regBit = createRegisterBit();
  const xorGate = createXorGate();
  const notGate = createNotGate();

  // REGISTERS region (top-left): clock + sample register loop
  builder.stampGrid(clock.grid, 4, 8, { transparentEmpty: true });
  builder.drawSegment(20, 11, 34, 11);
  builder.stampGrid(regBit.grid, 35, 4, { transparentEmpty: true });
  builder.addRegion('REGISTERS', 0, 0, 165, 56);

  // BIU region (top-right): MAR/MDR pulse bus + XOR address match
  builder.stampGrid(clock.grid, 175, 8, { transparentEmpty: true });
  builder.stampGrid(xorGate.grid, 198, 6, { transparentEmpty: true });
  builder.drawSegment(191, 11, 197, 11);
  builder.addRegion('BIU', 170, 0, 110, 56);

  // RAM region (bottom-left): addressable storage cell loops
  builder.stampGrid(regBit.grid, 6, 66, { transparentEmpty: true });
  builder.addRegion('RAM', 0, 60, 130, 60);

  // ALU region (bottom-center): arithmetic & logic gate array
  builder.stampGrid(xorGate.grid, 140, 68, { transparentEmpty: true });
  builder.stampGrid(notGate.grid, 165, 68, { transparentEmpty: true });
  builder.addRegion('ALU', 135, 60, 75, 60);

  // EU region (bottom-right): flag + control pulse injector
  builder.stampGrid(clock.grid, 220, 72, { transparentEmpty: true });
  builder.drawSegment(236, 75, 268, 75);
  builder.addRegion('EU', 215, 60, 65, 60);

  // Inter-unit Von Neumann bus spine connecting REGISTERS <-> BIU <-> ALU <-> EU
  builder.drawSegment(10, 57, 250, 57);
  builder.setCell(10, 58, CellState.ElectronTail);
  builder.setCell(11, 58, CellState.Conductor);

  return builder.build();
}

/**
 * Full 8-bit Von Neumann CPU wired genuinely inside the 4-state Wireworld cellular automaton.
 *
 * Combines `PC`, `CIR`, `AC`, `MAR`, `MDR`, general-purpose registers `R0..R3`, {@link ExecutionUnit},
 * {@link BusInterfaceUnit}, and {@link RamBank}, executing programs strictly via Fetch → Decode → Execute.
 */
export class VonNeumannCpu {
  public readonly ram: RamBank;
  public readonly biu: BusInterfaceUnit;
  public readonly eu: ExecutionUnit;
  public readonly pc: WireworldRegister8;
  public readonly cir: WireworldRegister8;
  public readonly acReg: WireworldRegister8;
  public readonly gprRegs: readonly [
    WireworldRegister8,
    WireworldRegister8,
    WireworldRegister8,
    WireworldRegister8,
  ];
  public readonly floorplan: BuiltCircuit;

  private phaseState: CpuPhase = 'IDLE';
  private haltedFlag = false;
  private cycles = 0;
  private totalTicks = 0;
  private latestInstruction: CpuInstruction | null = null;

  /**
   * Instantiates a Wireworld Von Neumann CPU with all registers, ALU, EU, BIU, and RAM wired.
   *
   * @param ramSize - Addressable RAM capacity in bytes (`1..256`, default `256`).
   * @throws `RangeError` When `ramSize` is not an integer in `[1, 256]`.
   */
  public constructor(ramSize: number = DEFAULT_RAM_SIZE) {
    this.eu = new ExecutionUnit();
    const sharedReg = createRegister8();
    const biuCircuits: BiuCircuitBundle = {
      register8: sharedReg,
      xor8: this.eu.circuitBundle.xor8,
      zeroDetector: this.eu.circuitBundle.zeroDetector8,
    };
    this.ram = new RamBank(ramSize, biuCircuits);
    this.biu = new BusInterfaceUnit(this.ram);
    this.pc = new WireworldRegister8('PC', sharedReg);
    this.cir = new WireworldRegister8('CIR', sharedReg);
    this.acReg = new WireworldRegister8('AC', sharedReg);
    this.gprRegs = [
      new WireworldRegister8('R0', sharedReg),
      new WireworldRegister8('R1', sharedReg),
      new WireworldRegister8('R2', sharedReg),
      new WireworldRegister8('R3', sharedReg),
    ];
    this.floorplan = createCpuFloorplan();
  }

  /** Whether execution has reached `HLT` or trapped on `DIV` by zero. */
  public get halted(): boolean {
    return this.haltedFlag;
  }

  /** Current or most recently completed execution phase. */
  public get phase(): CpuPhase {
    return this.phaseState;
  }

  /** Number of completed Fetch–Decode–Execute instruction cycles. */
  public get cycleCount(): number {
    return this.cycles;
  }

  /** Cumulative Wireworld CA ticks across all registers, bus transactions, RAM, and ALU runs. */
  public get totalTicksExecuted(): number {
    return this.totalTicks;
  }

  /** Returns the current immutable {@link CpuSnapshot}. */
  public snapshot(): CpuSnapshot {
    return {
      pc: this.pc.lastValue,
      cir: this.cir.lastValue,
      ac: this.acReg.lastValue,
      mar: this.biu.mar.lastValue,
      mdr: this.biu.mdr.lastValue,
      registers: this.eu.getRegistersSnapshot(),
      flags: this.eu.flags,
      phase: this.phaseState,
      halted: this.haltedFlag,
      cycleCount: this.cycles,
      totalTicksExecuted: this.totalTicks,
      lastInstruction: this.latestInstruction,
      busTransfer: this.biu.lastTransfer,
    };
  }

  /**
   * Resets all architectural registers (`PC`, `CIR`, `AC`, `MAR`, `MDR`, `R0..R3`), flags,
   * RAM contents, and cycle counters back to initial power-on state.
   */
  public reset(): void {
    this.pc.reset();
    this.cir.reset();
    this.acReg.reset();
    for (const reg of this.gprRegs) {
      reg.reset();
    }
    this.biu.reset();
    this.eu.reset();
    this.phaseState = 'IDLE';
    this.haltedFlag = false;
    this.cycles = 0;
    this.totalTicks = 0;
    this.latestInstruction = null;
  }

  /**
   * Loads machine-code bytes into RAM starting at `startAddress` after resetting CPU state.
   *
   * @param program - Byte array (`Uint8Array` or `number[]`) containing encoded instructions/data.
   * @param startAddress - Initial RAM load address and starting `PC` (`0..ram.size - 1`, default `0`).
   * @returns Total CA ticks spent initializing RAM and `PC`.
   */
  public loadProgram(program: readonly number[] | Uint8Array, startAddress = 0): number {
    this.reset();
    const ramTicks = this.ram.loadBytes(startAddress, program);
    const pcTicks = this.pc.write(startAddress);
    const delta = ramTicks + pcTicks;
    this.totalTicks += delta;
    return delta;
  }

  private writeCpuRegister(index: RegisterIndex, value: number): number {
    this.eu.setRegister(index, value);
    return this.gprRegs[index].write(value);
  }

  private readCpuRegister(index: RegisterIndex): { readonly value: number; readonly ticksExecuted: number } {
    const res = this.gprRegs[index].read();
    this.eu.setRegister(index, res.value);
    return res;
  }

  /**
   * Executes one complete **Fetch → Decode → Execute** cycle in genuine Wireworld CA hardware.
   *
   * If the CPU is already halted (`halted === true`), returns immediately without advancing ticks.
   *
   * @returns Detailed {@link CpuStepResult} including executed phases and updated snapshot.
   */
  public stepInstruction(): CpuStepResult {
    if (this.haltedFlag) {
      return {
        executed: false,
        phases: ['HALTED'],
        instruction: null,
        aluResult: null,
        ticksExecuted: 0,
        snapshot: this.snapshot(),
      };
    }

    let stepTicks = 0;
    const phases: CpuPhase[] = [];

    // 1. FETCH
    this.phaseState = 'FETCH';
    phases.push('FETCH');
    const pcRead = this.pc.read();
    stepTicks += pcRead.ticksExecuted;

    const opFetch = this.biu.readMemory(pcRead.value);
    stepTicks += opFetch.ticksExecuted;

    stepTicks += this.cir.write(opFetch.value);

    const argAddr = (pcRead.value + 1) % this.ram.size;
    const argFetch = this.biu.readMemory(argAddr);
    stepTicks += argFetch.ticksExecuted;

    const nextPc = (pcRead.value + 2) % this.ram.size;
    stepTicks += this.pc.write(nextPc);

    // 2. DECODE
    this.phaseState = 'DECODE';
    phases.push('DECODE');
    const instruction = decodeInstruction(opFetch.value, argFetch.value);
    this.latestInstruction = instruction;

    // 3. EXECUTE
    this.phaseState = 'EXECUTE';
    phases.push('EXECUTE');
    let aluResult: AluResult | null = null;

    if (instruction.mnemonic === 'NOP') {
      // Intentional no-op
    } else if (instruction.mnemonic === 'LOAD') {
      stepTicks += this.writeCpuRegister(instruction.destReg, instruction.operand);
      this.eu.setAccumulator(instruction.operand);
      stepTicks += this.acReg.write(instruction.operand);
    } else if (instruction.mnemonic === 'MOV_RM') {
      const mov = this.biu.movRegFromMem(instruction.destReg, instruction.operand, (reg, val) => {
        stepTicks += this.writeCpuRegister(reg, val);
      });
      stepTicks += mov.ticksExecuted;
      this.eu.setAccumulator(mov.value);
      stepTicks += this.acReg.write(mov.value);
    } else if (instruction.mnemonic === 'MOV_MR') {
      const mov = this.biu.movMemFromReg(instruction.operand, instruction.srcReg, (reg) => {
        const read = this.readCpuRegister(reg);
        stepTicks += read.ticksExecuted;
        return read.value;
      });
      stepTicks += mov.ticksExecuted;
    } else if (instruction.mnemonic === 'MOV_RR') {
      const read = this.readCpuRegister(instruction.srcReg);
      stepTicks += read.ticksExecuted;
      stepTicks += this.writeCpuRegister(instruction.destReg, read.value);
      this.eu.setAccumulator(read.value);
      stepTicks += this.acReg.write(read.value);
    } else if (ALU_MNEMONIC_SET.has(instruction.mnemonic)) {
      aluResult = this.eu.executeRegisterOp(
        instruction.mnemonic as AluOpcode,
        instruction.destReg,
        instruction.srcReg,
      );
      stepTicks += aluResult.ticksExecuted;
      if (aluResult.flags.divideByZero) {
        this.haltedFlag = true;
        this.phaseState = 'HALTED';
        phases.push('HALTED');
      } else {
        stepTicks += this.gprRegs[instruction.destReg].write(aluResult.result);
        stepTicks += this.acReg.write(this.eu.accumulator);
      }
    } else if (instruction.mnemonic === 'JMP') {
      stepTicks += this.pc.write(instruction.operand % this.ram.size);
    } else if (instruction.mnemonic === 'JZ') {
      if (this.eu.flags.zero) {
        stepTicks += this.pc.write(instruction.operand % this.ram.size);
      }
    } else {
      // HLT
      this.haltedFlag = true;
      this.phaseState = 'HALTED';
      phases.push('HALTED');
    }

    this.cycles += 1;
    this.totalTicks += stepTicks;

    return {
      executed: true,
      phases,
      instruction,
      aluResult,
      ticksExecuted: stepTicks,
      snapshot: this.snapshot(),
    };
  }

  /**
   * Repeatedly executes instruction cycles until `HLT` (or trap) or `maxCycles` is reached.
   *
   * @param maxCycles - Positive integer cycle budget (default `1000`).
   * @returns Summary {@link CpuRunResult} with halt status, executed cycles, and final snapshot.
   * @throws `RangeError` When `maxCycles` is not a positive integer.
   */
  public run(maxCycles = 1000): CpuRunResult {
    if (!Number.isInteger(maxCycles) || maxCycles < 1) {
      throw new RangeError(`maxCycles must be a positive integer, got ${String(maxCycles)}.`);
    }

    let executedCount = 0;
    while (!this.haltedFlag && executedCount < maxCycles) {
      this.stepInstruction();
      executedCount += 1;
    }

    return {
      halted: this.haltedFlag,
      cyclesExecuted: executedCount,
      totalTicksExecuted: this.totalTicks,
      snapshot: this.snapshot(),
    };
  }
}
