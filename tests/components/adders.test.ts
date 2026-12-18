import { describe, expect, it } from 'vitest';
import {
  type AdderCircuit,
  assertUint8,
  createFullAdder,
  createHalfAdder,
  createRippleCarryAdder8,
  createSubtractor8,
  createWireCrossover,
  readByteProbes,
} from '../../src/components/adders.ts';
import { isProbeHigh } from '../../src/components/gates.ts';
import { CellState, CircuitBuilder, stepGrid } from '../../src/core/index.ts';

/**
 * Injects synchronized pulses on selected input probes (via a 1-column left lead-in),
 * runs the Wireworld CA for `latencyTicks`, and reads every output probe plus quiescence.
 */
function runAdderCircuit(
  circuit: AdderCircuit,
  activeInputs: readonly string[],
  quiescentTicks: number,
): { outputs: Record<string, boolean>; remainingHeads: number } {
  const builder = new CircuitBuilder(circuit.grid.width + 1, circuit.grid.height);
  builder.stampGrid(circuit.grid, 1, 0);

  for (const name of activeInputs) {
    const probe = circuit.probes.get(name)!;
    builder.setCell(probe.x, probe.y, CellState.ElectronTail);
    builder.setCell(probe.x + 1, probe.y, CellState.ElectronHead);
  }

  const atLatency = stepGrid(builder.buildGrid(), circuit.latencyTicks);
  const outputs: Record<string, boolean> = {};
  for (const outName of circuit.outputNames) {
    const probe = circuit.probes.get(outName)!;
    outputs[outName] = isProbeHigh(atLatency, { ...probe, x: probe.x + 1 });
  }

  const settled = stepGrid(atLatency, quiescentTicks);
  return { outputs, remainingHeads: settled.countStates().electronHead };
}

describe('components/adders', () => {
  it('routes crossing Wireworld signals cleanly without interference in WireCrossover', () => {
    const crossover = createWireCrossover();

    for (const a of [false, true]) {
      for (const b of [false, true]) {
        const inputs: string[] = [];
        if (a) inputs.push('A');
        if (b) inputs.push('B');
        const { outputs, remainingHeads } = runAdderCircuit(crossover, inputs, 20);
        expect(outputs).toEqual({ OUT_B: b, OUT_A: a });
        expect(remainingHeads).toBe(0);
      }
    }
  });

  it('verifies all 4 truth-table rows of the Wireworld Half-Adder', () => {
    const halfAdder = createHalfAdder();

    for (const a of [0, 1]) {
      for (const b of [0, 1]) {
        const inputs: string[] = [];
        if (a === 1) inputs.push('A');
        if (b === 1) inputs.push('B');
        const { outputs, remainingHeads } = runAdderCircuit(halfAdder, inputs, 25);
        expect(outputs).toEqual({
          SUM: (a ^ b) === 1,
          CARRY: (a & b) === 1,
        });
        expect(remainingHeads).toBe(0);
      }
    }
  });

  it('verifies all 8 truth-table rows of the Wireworld Full-Adder', () => {
    const fullAdder = createFullAdder();

    for (const a of [0, 1]) {
      for (const b of [0, 1]) {
        for (const cin of [0, 1]) {
          const inputs: string[] = [];
          if (a === 1) inputs.push('A');
          if (b === 1) inputs.push('B');
          if (cin === 1) inputs.push('CIN');
          const sum = a + b + cin;
          const { outputs, remainingHeads } = runAdderCircuit(fullAdder, inputs, 35);
          expect(outputs).toEqual({
            SUM: (sum & 1) === 1,
            COUT: ((sum >> 1) & 1) === 1,
          });
          expect(remainingHeads).toBe(0);
        }
      }
    }
  });

  it('validates 8-bit operands and bit probe readers', () => {
    expect(assertUint8(0)).toBe(0);
    expect(assertUint8(255)).toBe(255);
    expect(() => assertUint8(-1, 'operand')).toThrow(RangeError);
    expect(() => assertUint8(256, 'operand')).toThrow(RangeError);
    expect(() => assertUint8(1.5, 'operand')).toThrow(RangeError);

    const halfAdder = createHalfAdder();
    expect(() => readByteProbes(halfAdder.grid, halfAdder, 'S')).toThrow(/Missing bit probe/);
  });

  it('computes 8-bit addition with ripple carry across all 8 stages in Wireworld CA', () => {
    const adder8 = createRippleCarryAdder8();
    const cases: readonly [number, number, 0 | 1][] = [
      [0, 0, 0],
      [255, 1, 0],
      [127, 128, 0],
      [173, 92, 1],
      [255, 255, 1],
      [37, 45, 0],
    ];

    for (const [a, b, cin] of cases) {
      const inputs: string[] = [];
      for (let i = 0; i < 8; i += 1) {
        if ((a >> i) & 1) inputs.push(`A${i}`);
        if ((b >> i) & 1) inputs.push(`B${i}`);
      }
      if (cin === 1) inputs.push('CIN');

      const builder = new CircuitBuilder(adder8.grid.width + 1, adder8.grid.height);
      builder.stampGrid(adder8.grid, 1, 0);
      for (const name of inputs) {
        const probe = adder8.probes.get(name)!;
        builder.setCell(probe.x, probe.y, CellState.ElectronTail);
        builder.setCell(probe.x + 1, probe.y, CellState.ElectronHead);
      }

      const atLatency = stepGrid(builder.buildGrid(), adder8.latencyTicks);
      // Shift output probes +1 to match stamped offset
      const shiftedCircuit = {
        ...adder8,
        probes: new Map(
          Array.from(adder8.probes.entries()).map(([k, p]) => [k, { ...p, x: p.x + 1 }]),
        ),
      };
      const sum = readByteProbes(atLatency, shiftedCircuit, 'S');
      const cout = isProbeHigh(atLatency, shiftedCircuit.probes.get('COUT')!) ? 1 : 0;
      const settled = stepGrid(atLatency, 100);

      const expected = a + b + cin;
      expect(sum).toBe(expected & 0xff);
      expect(cout).toBe(expected >> 8);
      expect(settled.countStates().electronHead).toBe(0);
    }
  });

  it('computes 8-bit two\'s-complement subtraction in Wireworld CA', () => {
    const sub8 = createSubtractor8();
    const cases: readonly [number, number][] = [
      [10, 3],
      [0, 0],
      [255, 1],
      [3, 10],
      [100, 100],
      [200, 75],
    ];

    for (const [a, b] of cases) {
      const inputs: string[] = ['CLK'];
      for (let i = 0; i < 8; i += 1) {
        if ((a >> i) & 1) inputs.push(`A${i}`);
        if ((b >> i) & 1) inputs.push(`B${i}`);
      }

      const builder = new CircuitBuilder(sub8.grid.width + 1, sub8.grid.height);
      builder.stampGrid(sub8.grid, 1, 0);
      for (const name of inputs) {
        const probe = sub8.probes.get(name)!;
        builder.setCell(probe.x, probe.y, CellState.ElectronTail);
        builder.setCell(probe.x + 1, probe.y, CellState.ElectronHead);
      }

      const atLatency = stepGrid(builder.buildGrid(), sub8.latencyTicks);
      const shiftedCircuit = {
        ...sub8,
        probes: new Map(
          Array.from(sub8.probes.entries()).map(([k, p]) => [k, { ...p, x: p.x + 1 }]),
        ),
      };
      const diff = readByteProbes(atLatency, shiftedCircuit, 'D');
      const cout = isProbeHigh(atLatency, shiftedCircuit.probes.get('COUT')!) ? 1 : 0;
      const settled = stepGrid(atLatency, 100);

      expect(diff).toBe((a - b) & 0xff);
      expect(cout).toBe(a >= b ? 1 : 0);
      expect(settled.countStates().electronHead).toBe(0);
    }
  });
});
