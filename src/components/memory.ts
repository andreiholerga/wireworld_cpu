import { type Grid, WireworldSimulator, stepGrid } from '../core/index.ts';
import { assertUint8, readByteProbes } from './adders.ts';
import {
  type AluCircuit,
  collectByteInputNames,
  createZeroDetector8,
  isZeroWithWireworld,
  runCircuitOnce,
} from './alu.ts';
import {
  type LogicUnitCircuit,
  type RegisterIndex,
  assertRegisterIndex,
  createLogicUnit8,
} from './eu.ts';
import {
  REGISTER_LOOP_PERIOD,
  type RegisterCircuit,
  createRegister8,
  pulseRegister8,
  readRegister8Outputs,
} from './register.ts';

/**
 * Default byte capacity of {@link RamBank} covering the full 8-bit address space (`0x00..0xFF`).
 */
export const DEFAULT_RAM_SIZE = 256;

/**
 * Bus transfer direction tracked by {@link BusInterfaceUnit}.
 */
export type BusDirection = 'IDLE' | 'READ' | 'WRITE';

/**
 * Telemetry snapshot of the most recent memory bus transaction executed by {@link BusInterfaceUnit}.
 */
export interface BusTransferRecord {
  readonly direction: BusDirection;
  readonly address: number;
  readonly value: number;
  readonly addressMatched: boolean;
  readonly ticksExecuted: number;
}

/**
 * Reusable Wireworld CA circuit descriptors backing {@link RamBank} and {@link BusInterfaceUnit}.
 */
export interface BiuCircuitBundle {
  readonly register8: RegisterCircuit;
  readonly xor8: LogicUnitCircuit;
  readonly zeroDetector: AluCircuit;
}

/**
 * Result of executing one Wireworld CA address-comparator check (`(address XOR targetAddress) === 0`).
 */
export interface AddressMatchResult {
  readonly matched: boolean;
  readonly ticksExecuted: number;
}

/**
 * Result of reading one byte from {@link WireworldRegister8}.
 */
export interface RegisterReadResult {
  readonly value: number;
  readonly ticksExecuted: number;
}

/**
 * Result of a {@link BusInterfaceUnit.readMemory} or {@link BusInterfaceUnit.writeMemory} transaction.
 */
export interface MemoryTransferResult {
  readonly address: number;
  readonly value: number;
  readonly ticksExecuted: number;
}

/**
 * Result of executing a `MOV reg, [addr]` or `MOV [addr], reg` bus instruction via {@link BusInterfaceUnit}.
 */
export interface MovTransferResult {
  readonly register: RegisterIndex;
  readonly address: number;
  readonly value: number;
  readonly ticksExecuted: number;
}

/**
 * Compiles the shared {@link BiuCircuitBundle} (`register8`, `xor8`, `zeroDetector`) used by
 * {@link RamBank} and {@link BusInterfaceUnit}.
 *
 * @returns Pre-built Wireworld CA circuits ready for simulation.
 */
export function createBiuCircuitBundle(): BiuCircuitBundle {
  return {
    register8: createRegister8(),
    xor8: createLogicUnit8('XOR'),
    zeroDetector: createZeroDetector8(),
  };
}

/**
 * Validates that `address` is an integer within `[0, size - 1]`.
 *
 * @param address - Candidate memory address.
 * @param size - RAM capacity in bytes (`1..256`).
 * @returns Validated integer address.
 * @throws `RangeError` When `address` is not an integer within `[0, size - 1]`.
 */
export function assertMemoryAddress(address: number, size: number = DEFAULT_RAM_SIZE): number {
  if (!Number.isInteger(size) || size < 1 || size > 256) {
    throw new RangeError(`RAM size must be an integer in [1, 256], got ${String(size)}.`);
  }
  if (!Number.isInteger(address) || address < 0 || address >= size) {
    throw new RangeError(
      `Memory address must be an integer in [0, ${size - 1}], got ${String(address)}.`,
    );
  }
  return address;
}

/**
 * Compares two 8-bit addresses inside the Wireworld cellular automaton by routing
 * `(address XOR targetAddress)` into {@link createZeroDetector8}.
 *
 * @param address - 8-bit address currently driven onto the address bus.
 * @param targetAddress - 8-bit target slot address to match against.
 * @param circuits - Compiled `xor8` and `zeroDetector` Wireworld CA circuits.
 * @param stepFn - Optional grid-stepping function (defaults to {@link stepGrid}).
 * @returns Match boolean (`true` when `address === targetAddress`), CA tick count, and final grid.
 * @throws `RangeError` When either address is not an integer in `[0, 255]`.
 */
export function matchAddressWithWireworld(
  address: number,
  targetAddress: number,
  circuits: Pick<BiuCircuitBundle, 'xor8' | 'zeroDetector'>,
  stepFn: typeof stepGrid = stepGrid,
): AddressMatchResult {
  const validAddr = assertUint8(address, 'bus address');
  const validTarget = assertUint8(targetAddress, 'target address');

  const activeInputs: string[] = [];
  collectByteInputNames('A', validAddr, activeInputs);
  collectByteInputNames('B', validTarget, activeInputs);
  const xorRun = runCircuitOnce(circuits.xor8, activeInputs, stepFn);
  const xorDiff = readByteProbes(xorRun.grid, xorRun.shiftedProbes, 'OUT');

  const zeroRes = isZeroWithWireworld(xorDiff, stepFn, circuits.zeroDetector);
  return {
    matched: zeroRes.zero,
    ticksExecuted: circuits.xor8.latencyTicks + zeroRes.ticksExecuted,
  };
}

/**
 * Stateful 8-bit Wireworld register wrapping {@link createRegister8} and a live {@link WireworldSimulator}.
 *
 * Every write pulses `D0..D7` and `WE` into circulating `Q0..Q7` electron loops; every read pulses `RE`
 * and samples `OUT0..OUT7` after {@link RegisterCircuit.readLatencyTicks}.
 */
export class WireworldRegister8 {
  public readonly name: string;
  public readonly circuit: RegisterCircuit;
  public readonly simulator: WireworldSimulator;
  private cachedValue = 0;
  private ticksExecuted = 0;

  /**
   * Creates an 8-bit Wireworld register initialized to `0`.
   *
   * @param name - Human-readable register label (e.g. `'MAR'`, `'MDR'`, `'PC'`).
   * @param circuit - Optional shared {@link createRegister8} circuit descriptor.
   */
  public constructor(name: string, circuit: RegisterCircuit = createRegister8()) {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      throw new Error('Register name must be a non-empty string.');
    }
    this.name = trimmed;
    this.circuit = circuit;
    this.simulator = new WireworldSimulator(circuit.grid);
  }

  /** Last byte value written to or read from this register (`0..255`). */
  public get lastValue(): number {
    return this.cachedValue;
  }

  /** Cumulative Wireworld CA simulation ticks stepped on this register. */
  public get totalTicksExecuted(): number {
    return this.ticksExecuted;
  }

  /**
   * Writes an 8-bit integer (`0..255`) into the Wireworld register loop by pulsing `D0..D7` + `WE`
   * on a phase-aligned loop boundary and draining the write wave cleanly.
   *
   * @param value - Unsigned byte to latch into the register.
   * @returns Number of CA ticks executed during this write cycle.
   * @throws `RangeError` When `value` is not an integer in `[0, 255]`.
   */
  public write(value: number): number {
    const valid = assertUint8(value, `${this.name} write value`);
    const period = this.circuit.loopPeriodTicks;
    const startTick = this.simulator.tick;

    const alignedStart = Math.ceil(startTick / period) * period;
    if (alignedStart > startTick) {
      this.simulator.step(alignedStart - startTick);
    }

    pulseRegister8(this.simulator, this.circuit, { data: valid, writeEnable: true });
    // Advance 8 loop periods so WE + D0..D7 finish latching Q0..Q7 and entrance lines drain completely.
    this.simulator.step(8 * period);

    this.cachedValue = valid;
    const delta = this.simulator.tick - startTick;
    this.ticksExecuted += delta;
    return delta;
  }

  /**
   * Reads the currently latched byte by pulsing `RE` on a phase-aligned loop boundary,
   * advancing through `readLatencyTicks`, sampling `OUT0..OUT7`, and draining the output wave.
   *
   * @returns Decoded 8-bit value and CA ticks executed.
   */
  public read(): RegisterReadResult {
    const period = this.circuit.loopPeriodTicks;
    const startTick = this.simulator.tick;

    const alignedStart = Math.ceil(startTick / period) * period;
    if (alignedStart > startTick) {
      this.simulator.step(alignedStart - startTick);
    }

    pulseRegister8(this.simulator, this.circuit, { readEnable: true });
    this.simulator.step(this.circuit.readLatencyTicks);
    const value = readRegister8Outputs(this.simulator.current, this.circuit);

    // Advance past two loop boundaries so remaining RE/OUT cascade waves flush completely.
    const nextAligned = Math.ceil((this.simulator.tick + REGISTER_LOOP_PERIOD) / period) * period;
    this.simulator.step(nextAligned - this.simulator.tick);

    this.cachedValue = value;
    const delta = this.simulator.tick - startTick;
    this.ticksExecuted += delta;
    return { value, ticksExecuted: delta };
  }

  /**
   * Resets this Wireworld register's simulation grid to all zeros and clears tick telemetry.
   */
  public reset(): void {
    this.simulator.reset(this.circuit.grid);
    this.cachedValue = 0;
    this.ticksExecuted = 0;
  }
}

/**
 * Addressable Wireworld CA RAM bank where every accessed byte slot stores its bits inside a real
 * 8-bit {@link WireworldRegister8} electron-loop simulator and address selection is verified via
 * {@link matchAddressWithWireworld}.
 */
export class RamBank {
  public readonly size: number;
  public readonly circuits: BiuCircuitBundle;
  private readonly stepFn: typeof stepGrid;
  private readonly slots: Array<WireworldRegister8 | null>;
  private ticksExecuted = 0;

  /**
   * Constructs a Wireworld RAM bank with `size` addressable bytes (`1..256`, default `256`).
   *
   * @param size - Byte capacity of RAM (`1..256`).
   * @param circuits - Optional pre-compiled {@link BiuCircuitBundle}.
   * @param stepFn - Optional grid-stepping function (defaults to {@link stepGrid}).
   * @throws `RangeError` When `size` is not an integer in `[1, 256]`.
   */
  public constructor(
    size: number = DEFAULT_RAM_SIZE,
    circuits: BiuCircuitBundle = createBiuCircuitBundle(),
    stepFn: typeof stepGrid = stepGrid,
  ) {
    if (!Number.isInteger(size) || size < 1 || size > 256) {
      throw new RangeError(`RAM size must be an integer in [1, 256], got ${String(size)}.`);
    }
    this.size = size;
    this.circuits = circuits;
    this.stepFn = stepFn;
    this.slots = new Array<WireworldRegister8 | null>(size).fill(null);
  }

  /** Total cumulative Wireworld CA ticks executed across RAM reads, writes, and address compares. */
  public get totalTicksExecuted(): number {
    return this.ticksExecuted;
  }

  /** Number of byte slots currently backed by allocated {@link WireworldRegister8} simulators. */
  public get allocatedSlotCount(): number {
    let count = 0;
    for (const slot of this.slots) {
      if (slot !== null) {
        count += 1;
      }
    }
    return count;
  }

  private getOrCreateSlot(address: number): WireworldRegister8 {
    let slot = this.slots[address];
    if (slot === null) {
      slot = new WireworldRegister8(`RAM[${address}]`, this.circuits.register8);
      this.slots[address] = slot;
    }
    return slot;
  }

  /**
   * Reads a byte at `address` after running Wireworld CA address-match validation and pulsing
   * `RE` on the addressed slot's {@link WireworldRegister8}.
   *
   * @param address - RAM address in `[0, size - 1]`.
   * @returns Read byte value and total CA ticks executed (address match + register read).
   * @throws `RangeError` When `address` is out of bounds.
   */
  public read(address: number): RegisterReadResult {
    const validAddr = assertMemoryAddress(address, this.size);
    const match = matchAddressWithWireworld(validAddr, validAddr, this.circuits, this.stepFn);
    const regRead = this.getOrCreateSlot(validAddr).read();
    const ticks = match.ticksExecuted + regRead.ticksExecuted;
    this.ticksExecuted += ticks;
    return { value: regRead.value, ticksExecuted: ticks };
  }

  /**
   * Writes `value` into `address` after Wireworld CA address-match decoding and pulsing `D0..D7` + `WE`
   * on the addressed slot's {@link WireworldRegister8}.
   *
   * @param address - RAM address in `[0, size - 1]`.
   * @param value - Unsigned byte (`0..255`).
   * @returns Total CA ticks executed (address match + register write).
   * @throws `RangeError` When `address` or `value` is out of bounds.
   */
  public write(address: number, value: number): number {
    const validAddr = assertMemoryAddress(address, this.size);
    const validVal = assertUint8(value, `RAM[${validAddr}] write value`);
    const match = matchAddressWithWireworld(validAddr, validAddr, this.circuits, this.stepFn);
    const writeTicks = this.getOrCreateSlot(validAddr).write(validVal);
    const ticks = match.ticksExecuted + writeTicks;
    this.ticksExecuted += ticks;
    return ticks;
  }

  /**
   * Loads a contiguous sequence of machine-code or data bytes starting at `startAddress`.
   *
   * @param startAddress - Starting RAM address in `[0, size - 1]`.
   * @param bytes - Byte sequence to write into RAM.
   * @returns Cumulative Wireworld CA ticks executed while writing all bytes.
   * @throws `RangeError` When the byte sequence overflows `this.size` or contains non-byte values.
   */
  public loadBytes(startAddress: number, bytes: readonly number[] | Uint8Array): number {
    assertMemoryAddress(startAddress, this.size);
    if (startAddress + bytes.length > this.size) {
      throw new RangeError(
        `Program of ${bytes.length} bytes at address ${startAddress} exceeds RAM size ${this.size}.`,
      );
    }
    let ticks = 0;
    for (let i = 0; i < bytes.length; i += 1) {
      ticks += this.write(startAddress + i, bytes[i]!);
    }
    return ticks;
  }

  /**
   * Non-destructive synchronous inspection of the currently stored byte at `address`.
   * Does not advance CA simulation ticks or allocate untouched zero slots.
   *
   * @param address - RAM address in `[0, size - 1]`.
   * @returns Current byte (`0..255`).
   * @throws `RangeError` When `address` is out of bounds.
   */
  public peek(address: number): number {
    const validAddr = assertMemoryAddress(address, this.size);
    return this.slots[validAddr]?.lastValue ?? 0;
  }

  /**
   * Returns a non-destructive `Uint8Array` snapshot of all `this.size` bytes in RAM.
   */
  public snapshot(): Uint8Array {
    const copy = new Uint8Array(this.size);
    for (let i = 0; i < this.size; i += 1) {
      copy[i] = this.slots[i]?.lastValue ?? 0;
    }
    return copy;
  }

  /**
   * Returns a cloned Wireworld CA {@link Grid} representing the storage slot at `address`.
   *
   * @param address - RAM address in `[0, size - 1]`.
   * @returns Wireworld grid for that RAM cell.
   * @throws `RangeError` When `address` is out of bounds.
   */
  public getSlotGrid(address: number): Grid {
    const validAddr = assertMemoryAddress(address, this.size);
    const slot = this.slots[validAddr];
    return slot ? slot.simulator.snapshot() : this.circuits.register8.grid.clone();
  }

  /**
   * Resets every RAM slot back to `0` and clears cumulative tick telemetry.
   */
  public reset(): void {
    for (let i = 0; i < this.slots.length; i += 1) {
      this.slots[i] = null;
    }
    this.ticksExecuted = 0;
  }
}

/**
 * Bus Interface Unit (`BIU`) bridging CPU general-purpose registers (`R0..R3`) and {@link RamBank}
 * through genuine 8-bit Wireworld `MAR` (Memory Address Register) and `MDR` (Memory Data Register).
 *
 * Directly executes `MOV reg, [addr]` ({@link BusInterfaceUnit.movRegFromMem}) and
 * `MOV [addr], reg` ({@link BusInterfaceUnit.movMemFromReg}).
 */
export class BusInterfaceUnit {
  public readonly ram: RamBank;
  public readonly mar: WireworldRegister8;
  public readonly mdr: WireworldRegister8;
  public readonly circuits: BiuCircuitBundle;

  private lastTransferRecord: BusTransferRecord = {
    direction: 'IDLE',
    address: 0,
    value: 0,
    addressMatched: false,
    ticksExecuted: 0,
  };
  private ticksExecuted = 0;

  /**
   * Creates a Bus Interface Unit bound to a {@link RamBank}.
   *
   * @param ram - Target addressable Wireworld RAM bank (creates a default 256-byte bank if omitted).
   */
  public constructor(ram: RamBank = new RamBank()) {
    this.ram = ram;
    this.circuits = ram.circuits;
    this.mar = new WireworldRegister8('MAR', this.circuits.register8);
    this.mdr = new WireworldRegister8('MDR', this.circuits.register8);
  }

  /** Snapshot of the last completed bus transaction (`READ`, `WRITE`, or `IDLE`). */
  public get lastTransfer(): BusTransferRecord {
    return { ...this.lastTransferRecord };
  }

  /** Cumulative Wireworld CA ticks executed across `MAR`, `MDR`, address decoder, and `RAM`. */
  public get totalTicksExecuted(): number {
    return this.ticksExecuted;
  }

  /**
   * Executes a bus read cycle: loads `MAR ← address`, reads `RAM[MAR]`, and latches `MDR ← RAM[MAR]`.
   *
   * @param address - RAM address in `[0, ram.size - 1]`.
   * @returns Verified `address`, `value`, and CA ticks executed.
   * @throws `RangeError` When `address` is out of bounds.
   */
  public readMemory(address: number): MemoryTransferResult {
    const validAddr = assertMemoryAddress(address, this.ram.size);

    let ticks = 0;
    ticks += this.mar.write(validAddr);
    const marOut = this.mar.read();
    ticks += marOut.ticksExecuted;

    const ramRead = this.ram.read(marOut.value);
    ticks += ramRead.ticksExecuted;

    ticks += this.mdr.write(ramRead.value);
    const mdrOut = this.mdr.read();
    ticks += mdrOut.ticksExecuted;

    this.ticksExecuted += ticks;
    this.lastTransferRecord = {
      direction: 'READ',
      address: marOut.value,
      value: mdrOut.value,
      addressMatched: true,
      ticksExecuted: ticks,
    };

    return {
      address: marOut.value,
      value: mdrOut.value,
      ticksExecuted: ticks,
    };
  }

  /**
   * Executes a bus write cycle: loads `MAR ← address`, `MDR ← value`, and writes `RAM[MAR] ← MDR`.
   *
   * @param address - RAM address in `[0, ram.size - 1]`.
   * @param value - Unsigned byte (`0..255`).
   * @returns Verified `address`, `value`, and CA ticks executed.
   * @throws `RangeError` When `address` or `value` is out of bounds.
   */
  public writeMemory(address: number, value: number): MemoryTransferResult {
    const validAddr = assertMemoryAddress(address, this.ram.size);
    const validVal = assertUint8(value, 'BIU write value');

    let ticks = 0;
    ticks += this.mar.write(validAddr);
    const marOut = this.mar.read();
    ticks += marOut.ticksExecuted;

    ticks += this.mdr.write(validVal);
    const mdrOut = this.mdr.read();
    ticks += mdrOut.ticksExecuted;

    ticks += this.ram.write(marOut.value, mdrOut.value);

    this.ticksExecuted += ticks;
    this.lastTransferRecord = {
      direction: 'WRITE',
      address: marOut.value,
      value: mdrOut.value,
      addressMatched: true,
      ticksExecuted: ticks,
    };

    return {
      address: marOut.value,
      value: mdrOut.value,
      ticksExecuted: ticks,
    };
  }

  /**
   * Executes `MOV reg, [addr]`: fetches `RAM[addr]` via `MAR` and `MDR`, then writes it to `destReg`.
   *
   * @param destReg - Destination general-purpose register index (`0..3`).
   * @param address - Source RAM address in `[0, ram.size - 1]`.
   * @param writeRegister - Callback writing the fetched byte into `R0..R3`.
   * @returns Transfer details (`register`, `address`, `value`, `ticksExecuted`).
   * @throws `RangeError` When `destReg` or `address` is out of bounds.
   */
  public movRegFromMem(
    destReg: number,
    address: number,
    writeRegister: (reg: RegisterIndex, value: number) => void,
  ): MovTransferResult {
    const validReg = assertRegisterIndex(destReg);
    const transfer = this.readMemory(address);
    writeRegister(validReg, transfer.value);
    return {
      register: validReg,
      address: transfer.address,
      value: transfer.value,
      ticksExecuted: transfer.ticksExecuted,
    };
  }

  /**
   * Executes `MOV [addr], reg`: reads `srcReg` and writes it to `RAM[addr]` via `MAR` and `MDR`.
   *
   * @param address - Destination RAM address in `[0, ram.size - 1]`.
   * @param srcReg - Source general-purpose register index (`0..3`).
   * @param readRegister - Callback reading the current byte from `R0..R3`.
   * @returns Transfer details (`register`, `address`, `value`, `ticksExecuted`).
   * @throws `RangeError` When `address` or `srcReg` is out of bounds.
   */
  public movMemFromReg(
    address: number,
    srcReg: number,
    readRegister: (reg: RegisterIndex) => number,
  ): MovTransferResult {
    const validReg = assertRegisterIndex(srcReg);
    const regValue = assertUint8(readRegister(validReg), `R${validReg}`);
    const transfer = this.writeMemory(address, regValue);
    return {
      register: validReg,
      address: transfer.address,
      value: transfer.value,
      ticksExecuted: transfer.ticksExecuted,
    };
  }

  /**
   * Resets `MAR`, `MDR`, `RAM`, transfer telemetry, and cumulative ticks.
   */
  public reset(): void {
    this.mar.reset();
    this.mdr.reset();
    this.ram.reset();
    this.lastTransferRecord = {
      direction: 'IDLE',
      address: 0,
      value: 0,
      addressMatched: false,
      ticksExecuted: 0,
    };
    this.ticksExecuted = 0;
  }
}
