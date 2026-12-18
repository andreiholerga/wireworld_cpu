import { describe, expect, it } from 'vitest';
import {
  type AdderCircuit,
  createFullAdder,
  createHalfAdder,
  createWireCrossover,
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
});
