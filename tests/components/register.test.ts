import { describe, expect, it } from 'vitest';
import {
  REGISTER_LOOP_PERIOD,
  createRegister8,
  createRegisterBit,
  isRegisterBitOutputHigh,
  pulseRegister8,
  readRegister8Outputs,
} from '../../src/components/register.ts';
import { CellState, Grid, WireworldSimulator } from '../../src/core/index.ts';

function stepToTick(sim: WireworldSimulator, targetTick: number): void {
  const delta = targetTick - sim.tick;
  if (delta > 0) {
    sim.step(delta);
  }
}

describe('components/register', () => {
  it('loads, holds, reads, overwrites, and clears a 1-bit Wireworld Register loop', () => {
    const bit = createRegisterBit();
    const sim = new WireworldSimulator(bit.grid);
    const P = bit.loopPeriodTicks;

    const pulse = (name: 'D' | 'WE' | 'RE') => {
      const p = bit.probes.get(name)!;
      sim.current.set(p.x, p.y, CellState.ElectronTail);
      sim.current.set(p.x + 1, p.y, CellState.ElectronHead);
    };

    // Cycle 0: Load 1 (D=1, WE=1)
    pulse('D');
    pulse('WE');

    // Cycle 1: Hold (WE=0), Read (RE=1) -> OUT=1 at 1*P + readLatency
    stepToTick(sim, P);
    pulse('RE');
    stepToTick(sim, P + bit.readLatencyTicks);
    expect(isRegisterBitOutputHigh(sim.current, bit)).toBe(true);

    // Cycle 2: Hold (WE=0), Read (RE=1) -> OUT=1 still preserved
    stepToTick(sim, 2 * P);
    pulse('RE');
    stepToTick(sim, 2 * P + bit.readLatencyTicks);
    expect(isRegisterBitOutputHigh(sim.current, bit)).toBe(true);

    // Cycle 3: Clear to 0 (D=0, WE=1)
    stepToTick(sim, 3 * P);
    pulse('WE');

    // Cycle 4: Read (RE=1) -> OUT=0 and loop clears cleanly
    stepToTick(sim, 4 * P);
    pulse('RE');
    stepToTick(sim, 4 * P + bit.readLatencyTicks);
    expect(isRegisterBitOutputHigh(sim.current, bit)).toBe(false);

    stepToTick(sim, 5 * P);
    expect(sim.current.countStates().electronHead).toBe(0);
  });

  it('stores, holds across cycles, overwrites, and clears bytes in 8-bit Wireworld Register', () => {
    const reg8 = createRegister8();
    const sim = new WireworldSimulator(reg8.grid);
    const P = REGISTER_LOOP_PERIOD;

    // Cycle 0: Load 172 (0b10101100)
    pulseRegister8(sim, reg8, { data: 172, writeEnable: true });

    // Cycle 2: Hold (WE=0) + Read (RE=1) -> expect 172
    stepToTick(sim, 2 * P);
    pulseRegister8(sim, reg8, { readEnable: true });
    stepToTick(sim, 2 * P + reg8.readLatencyTicks);
    expect(readRegister8Outputs(sim.current, reg8)).toBe(172);

    // Cycle 22: Overwrite with 83 (0b01010011)
    stepToTick(sim, 22 * P);
    pulseRegister8(sim, reg8, { data: 83, writeEnable: true });

    // Cycle 24: Hold + Read -> expect 83
    stepToTick(sim, 24 * P);
    pulseRegister8(sim, reg8, { readEnable: true });
    stepToTick(sim, 24 * P + reg8.readLatencyTicks);
    expect(readRegister8Outputs(sim.current, reg8)).toBe(83);

    // Cycle 44: Clear to 0 (D=0, WE=1)
    stepToTick(sim, 44 * P);
    pulseRegister8(sim, reg8, { data: 0, writeEnable: true });

    // Cycle 46: Read -> expect 0 and all loops extinguished
    stepToTick(sim, 46 * P);
    pulseRegister8(sim, reg8, { readEnable: true });
    stepToTick(sim, 46 * P + reg8.readLatencyTicks);
    expect(readRegister8Outputs(sim.current, reg8)).toBe(0);

    stepToTick(sim, 48 * P);
    expect(sim.current.countStates().electronHead).toBe(0);
  });

  it('validates register circuit kind, dimensions, and 8-bit data bounds', () => {
    const bit = createRegisterBit();
    const reg8 = createRegister8();
    const sim = new WireworldSimulator(reg8.grid);

    expect(() => pulseRegister8(sim, bit, { data: 1, writeEnable: true })).toThrow(/requires a "register8"/i);
    expect(() => pulseRegister8(sim, reg8, { data: 256, writeEnable: true })).toThrow(RangeError);
    expect(() => pulseRegister8(sim, reg8, { data: -1, writeEnable: true })).toThrow(RangeError);

    const wrongSim = new WireworldSimulator(new Grid(10, 10));
    expect(() => pulseRegister8(wrongSim, reg8, { writeEnable: true })).toThrow(RangeError);
  });
});
