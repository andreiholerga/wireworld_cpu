import { describe, expect, it } from 'vitest';
import {
  BusInterfaceUnit,
  DEFAULT_RAM_SIZE,
  ExecutionUnit,
  RamBank,
  WireworldRegister8,
  assertMemoryAddress,
  createBiuCircuitBundle,
  matchAddressWithWireworld,
} from '../../src/components/index.ts';

describe('components/memory', () => {
  const circuits = createBiuCircuitBundle();

  it('matches 8-bit bus addresses genuinely inside Wireworld XOR8 + ZeroDetector8 CA', () => {
    const hit = matchAddressWithWireworld(42, 42, circuits);
    expect(hit.matched).toBe(true);
    expect(hit.ticksExecuted).toBeGreaterThan(0);

    const miss = matchAddressWithWireworld(42, 43, circuits);
    expect(miss.matched).toBe(false);
    expect(miss.ticksExecuted).toBeGreaterThan(0);

    expect(matchAddressWithWireworld(0, 0, circuits).matched).toBe(true);
    expect(matchAddressWithWireworld(255, 255, circuits).matched).toBe(true);
    expect(matchAddressWithWireworld(255, 0, circuits).matched).toBe(false);
  });

  it('writes, holds, reads, overwrites, and resets WireworldRegister8', () => {
    const mar = new WireworldRegister8('MAR', circuits.register8);
    expect(mar.lastValue).toBe(0);
    expect(mar.totalTicksExecuted).toBe(0);

    // Trigger non-aligned start branch after a prior read leaves ticks mid-cycle
    const writeTicks = mar.write(0xab);
    expect(writeTicks).toBeGreaterThan(0);
    expect(mar.lastValue).toBe(0xab);

    const read1 = mar.read();
    expect(read1.value).toBe(0xab);
    expect(read1.ticksExecuted).toBeGreaterThan(0);

    // Second write starts immediately from phase-aligned boundary and overwrites stored loops
    mar.write(0x34);
    expect(mar.read().value).toBe(0x34);

    // Non-aligned step branch: manually step 3 ticks off loop phase before read and write
    mar.simulator.step(3);
    expect(mar.read().value).toBe(0x34);
    mar.simulator.step(5);
    mar.write(0x7f);
    expect(mar.read().value).toBe(0x7f);
    expect(mar.totalTicksExecuted).toBeGreaterThan(writeTicks);

    mar.reset();
    expect(mar.lastValue).toBe(0);
    expect(mar.totalTicksExecuted).toBe(0);
    expect(mar.read().value).toBe(0);
  });

  it('stores and retrieves bytes in addressable RamBank with snapshots and grids', () => {
    const ram = new RamBank(16, circuits);
    expect(ram.size).toBe(16);
    expect(ram.allocatedSlotCount).toBe(0);

    // Untouched slot peek and grid clone
    expect(ram.peek(3)).toBe(0);
    const emptySlotGrid = ram.getSlotGrid(3);
    expect(emptySlotGrid.countStates().electronHead).toBe(0);

    // Reading an untouched slot executes CA read returning 0
    const initialRead = ram.read(3);
    expect(initialRead.value).toBe(0);
    expect(ram.allocatedSlotCount).toBe(1);

    // Writing and loading contiguous bytes
    const writeTicks = ram.write(3, 219);
    expect(writeTicks).toBeGreaterThan(0);
    expect(ram.peek(3)).toBe(219);
    expect(ram.read(3).value).toBe(219);
    expect(ram.getSlotGrid(3).countStates().electronHead).toBeGreaterThan(0);

    const loadTicks = ram.loadBytes(8, [10, 20, 30, 40]);
    expect(loadTicks).toBeGreaterThan(0);
    expect(ram.read(8).value).toBe(10);
    expect(ram.read(11).value).toBe(40);

    const snap = ram.snapshot();
    expect(snap).toBeInstanceOf(Uint8Array);
    expect(snap.length).toBe(16);
    expect(snap[3]).toBe(219);
    expect(snap[8]).toBe(10);
    expect(snap[11]).toBe(40);
    expect(ram.totalTicksExecuted).toBeGreaterThan(0);

    ram.reset();
    expect(ram.allocatedSlotCount).toBe(0);
    expect(ram.peek(3)).toBe(0);
    expect(ram.totalTicksExecuted).toBe(0);
  });

  it('executes MOV reg, [addr] and MOV [addr], reg across BIU (MAR, MDR, RAM, EU)', () => {
    const ram = new RamBank(32, circuits);
    const biu = new BusInterfaceUnit(ram);
    const eu = new ExecutionUnit();

    expect(biu.lastTransfer.direction).toBe('IDLE');
    expect(biu.totalTicksExecuted).toBe(0);

    // Load registers R0 = 77, R2 = 199 and transfer via MOV [addr], reg -> MOV reg, [addr]
    eu.setRegister(0, 77);
    eu.setRegister(2, 199);

    const storeRes = biu.movMemFromReg(12, 0, (r) => eu.getRegister(r));
    expect(storeRes).toMatchObject({ register: 0, address: 12, value: 77 });
    expect(storeRes.ticksExecuted).toBeGreaterThan(0);
    expect(biu.lastTransfer).toMatchObject({
      direction: 'WRITE',
      address: 12,
      value: 77,
      addressMatched: true,
    });
    expect(biu.mar.lastValue).toBe(12);
    expect(biu.mdr.lastValue).toBe(77);

    const storeR2 = biu.movMemFromReg(25, 2, (r) => eu.getRegister(r));
    expect(storeR2.value).toBe(199);

    // Load RAM[12] -> R1 and RAM[25] -> R3
    const loadR1 = biu.movRegFromMem(1, 12, (r, v) => eu.setRegister(r, v));
    expect(loadR1).toMatchObject({ register: 1, address: 12, value: 77 });
    expect(biu.lastTransfer).toMatchObject({
      direction: 'READ',
      address: 12,
      value: 77,
      addressMatched: true,
    });
    expect(eu.getRegister(1)).toBe(77);

    biu.movRegFromMem(3, 25, (r, v) => eu.setRegister(r, v));
    expect(eu.getRegister(3)).toBe(199);

    // Default constructor smoke test for BusInterfaceUnit() with default 256-byte RamBank
    const defaultBiu = new BusInterfaceUnit();
    expect(defaultBiu.ram.size).toBe(DEFAULT_RAM_SIZE);

    biu.reset();
    expect(biu.lastTransfer.direction).toBe('IDLE');
    expect(biu.totalTicksExecuted).toBe(0);
    expect(ram.peek(12)).toBe(0);
  });

  it('validates register names, RAM sizes, addresses, and byte bounds strictly', () => {
    expect(() => new WireworldRegister8('   ', circuits.register8)).toThrow(/non-empty/);

    expect(() => assertMemoryAddress(0, 0)).toThrow(RangeError);
    expect(() => assertMemoryAddress(0, 257)).toThrow(RangeError);
    expect(() => assertMemoryAddress(-1, 16)).toThrow(RangeError);
    expect(() => assertMemoryAddress(16, 16)).toThrow(RangeError);
    expect(() => assertMemoryAddress(1.5, 16)).toThrow(RangeError);
    expect(assertMemoryAddress(15, 16)).toBe(15);

    expect(() => new RamBank(0, circuits)).toThrow(RangeError);
    expect(() => new RamBank(300, circuits)).toThrow(RangeError);

    const ram = new RamBank(8, circuits);
    expect(() => ram.loadBytes(6, [1, 2, 3])).toThrow(RangeError);
    expect(() => ram.write(0, 256)).toThrow(RangeError);
    expect(() => ram.read(8)).toThrow(RangeError);

    const biu = new BusInterfaceUnit(ram);
    expect(() => biu.movRegFromMem(4, 0, () => {})).toThrow(RangeError);
    expect(() => biu.movMemFromReg(0, -1, () => 0)).toThrow(RangeError);
  });
});
