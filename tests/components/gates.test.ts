import { describe, expect, it } from 'vitest';
import {
  type GateCircuit,
  createAndGate,
  createClockGenerator,
  createDiode,
  createNotGate,
  createOrGate,
  createXorGate,
  isProbeHigh,
} from '../../src/components/gates.ts';
import { CellState, CircuitBuilder, stepGrid } from '../../src/core/index.ts';

/**
 * Helper that clones a gate circuit, injects pulses on selected input probes (with a tail behind
 * when x > 0 or inside an added lead-in), steps for `latencyTicks`, and checks `OUT`.
 */
function runGateWithInputs(
  circuit: GateCircuit,
  activeInputs: readonly string[],
): boolean {
  // Extend 1 column left so x=0 inputs can receive a clean (tail at x=0, head at x=1) pulse.
  const builder = new CircuitBuilder(circuit.grid.width + 1, circuit.grid.height);
  builder.stampGrid(circuit.grid, 1, 0);

  for (const name of activeInputs) {
    const probe = circuit.probes.get(name);
    if (!probe) {
      throw new Error(`Missing probe ${name}`);
    }
    builder.setCell(probe.x, probe.y, CellState.ElectronTail);
    builder.setCell(probe.x + 1, probe.y, CellState.ElectronHead);
  }

  const outProbe = circuit.probes.get(circuit.outputName)!;
  const shiftedOut = { ...outProbe, x: outProbe.x + 1 };
  const resultGrid = stepGrid(builder.buildGrid(), circuit.latencyTicks);
  return isProbeHigh(resultGrid, shiftedOut);
}

describe('components/gates', () => {
  it('generates periodic pulses from the Wireworld clock generator and validates parameters', () => {
    for (const period of [6, 8, 12]) {
      const clock = createClockGenerator(period, 4);
      const outProbe = clock.probes.get('OUT')!;
      const observedTicks: number[] = [];

      let current = clock.grid;
      for (let tick = 1; tick <= period * 2 + clock.latencyTicks; tick += 1) {
        current = stepGrid(current, 1);
        if (isProbeHigh(current, outProbe)) {
          observedTicks.push(tick);
        }
      }

      expect(observedTicks.length).toBeGreaterThanOrEqual(2);
      expect(observedTicks[0]).toBe(clock.latencyTicks);
      expect(observedTicks[1] - observedTicks[0]).toBe(period);
    }

    expect(() => createClockGenerator(4)).toThrow(RangeError);
    expect(() => createClockGenerator(7)).toThrow(RangeError);
    expect(() => createClockGenerator(66)).toThrow(RangeError);
    expect(() => createClockGenerator(8, 1)).toThrow(RangeError);
    expect(() => createClockGenerator(8, 33)).toThrow(RangeError);
  });

  it('conducts forward and blocks reverse in both left and right Wireworld diodes', () => {
    const rightDiode = createDiode('right');
    const rIn = rightDiode.probes.get('IN')!;
    const rOut = rightDiode.probes.get('OUT')!;

    // Forward (IN -> OUT) conducts
    const fwdBuilder = CircuitBuilder.fromGrid(rightDiode.grid);
    fwdBuilder.injectPulse(rIn.x + 1, rIn.y, rIn.x, rIn.y);
    const fwdResult = stepGrid(fwdBuilder.buildGrid(), rightDiode.latencyTicks - 1);
    expect(isProbeHigh(fwdResult, rOut)).toBe(true);

    // Reverse (OUT -> IN) blocks
    const revBuilder = CircuitBuilder.fromGrid(rightDiode.grid);
    revBuilder.injectPulse(rOut.x - 1, rOut.y, rOut.x, rOut.y);
    for (let t = 1; t <= 12; t += 1) {
      expect(isProbeHigh(stepGrid(revBuilder.buildGrid(), t), rIn)).toBe(false);
    }

    // Left-conducting diode
    const leftDiode = createDiode('left');
    const lIn = leftDiode.probes.get('IN')!;
    const lOut = leftDiode.probes.get('OUT')!;

    const leftFwd = CircuitBuilder.fromGrid(leftDiode.grid);
    leftFwd.injectPulse(lIn.x - 1, lIn.y, lIn.x, lIn.y);
    expect(isProbeHigh(stepGrid(leftFwd.buildGrid(), leftDiode.latencyTicks - 1), lOut)).toBe(true);

    const leftRev = CircuitBuilder.fromGrid(leftDiode.grid);
    leftRev.injectPulse(lOut.x + 1, lOut.y, lOut.x, lOut.y);
    for (let t = 1; t <= 12; t += 1) {
      expect(isProbeHigh(stepGrid(leftRev.buildGrid(), t), lIn)).toBe(false);
    }

    expect(() => createDiode('up' as 'right')).toThrow(/Invalid diode direction/);
  });

  it('verifies the full truth table and zero backward crosstalk of the Wireworld OR gate', () => {
    const orGate = createOrGate();

    expect(runGateWithInputs(orGate, [])).toBe(false); // 0 OR 0 = 0
    expect(runGateWithInputs(orGate, ['A'])).toBe(true); // 1 OR 0 = 1
    expect(runGateWithInputs(orGate, ['B'])).toBe(true); // 0 OR 1 = 1
    expect(runGateWithInputs(orGate, ['A', 'B'])).toBe(true); // 1 OR 1 = 1

    // Verify A=1 does not echo backwards to probe B
    const builder = new CircuitBuilder(orGate.grid.width + 1, orGate.grid.height);
    builder.stampGrid(orGate.grid, 1, 0);
    const probeA = orGate.probes.get('A')!;
    const probeB = orGate.probes.get('B')!;
    const shiftedB = { ...probeB, x: probeB.x + 1 };
    builder.setCell(probeA.x, probeA.y, CellState.ElectronTail);
    builder.setCell(probeA.x + 1, probeA.y, CellState.ElectronHead);
    let sim = builder.buildGrid();
    for (let t = 1; t <= 20; t += 1) {
      sim = stepGrid(sim, 1);
      expect(isProbeHigh(sim, shiftedB)).toBe(false);
    }
  });

  it('verifies the full truth table of the Wireworld NOT gate via 3-head suppression', () => {
    const notGate = createNotGate();

    // Without CLK, neither A=0 nor A=1 produces output
    expect(runGateWithInputs(notGate, [])).toBe(false);
    expect(runGateWithInputs(notGate, ['A'])).toBe(false);

    // With synchronized CLK:
    // A = 0, CLK = 1 => OUT = 1
    expect(runGateWithInputs(notGate, ['CLK'])).toBe(true);
    // A = 1, CLK = 1 => OUT = 0 (3-head suppression blocks CLK pulse across entire window)
    expect(runGateWithInputs(notGate, ['A', 'CLK'])).toBe(false);

    const suppressed = new CircuitBuilder(notGate.grid.width + 1, notGate.grid.height);
    suppressed.stampGrid(notGate.grid, 1, 0);
    const probeA = notGate.probes.get('A')!;
    const probeClk = notGate.probes.get('CLK')!;
    const probeOut = notGate.probes.get('OUT')!;
    suppressed.setCell(probeA.x, probeA.y, CellState.ElectronTail);
    suppressed.setCell(probeA.x + 1, probeA.y, CellState.ElectronHead);
    suppressed.setCell(probeClk.x, probeClk.y, CellState.ElectronTail);
    suppressed.setCell(probeClk.x + 1, probeClk.y, CellState.ElectronHead);
    let sim = suppressed.buildGrid();
    const shiftedOut = { ...probeOut, x: probeOut.x + 1 };
    for (let t = 1; t <= 25; t += 1) {
      sim = stepGrid(sim, 1);
      expect(isProbeHigh(sim, shiftedOut)).toBe(false);
    }
  });

  it('verifies the full truth table and clean quiescence of the Wireworld AND gate', () => {
    const andGate = createAndGate();

    expect(runGateWithInputs(andGate, [])).toBe(false); // 0 AND 0 = 0
    expect(runGateWithInputs(andGate, ['A'])).toBe(false); // 1 AND 0 = 0
    expect(runGateWithInputs(andGate, ['B'])).toBe(false); // 0 AND 1 = 0
    expect(runGateWithInputs(andGate, ['A', 'B'])).toBe(true); // 1 AND 1 = 1

    // Verify no stray pulses remain across 80 ticks for A=1, B=0 and A=1, B=1
    for (const active of [['A'], ['B'], ['A', 'B']] as const) {
      const builder = new CircuitBuilder(andGate.grid.width + 1, andGate.grid.height);
      builder.stampGrid(andGate.grid, 1, 0);
      for (const name of active) {
        const probe = andGate.probes.get(name)!;
        builder.setCell(probe.x, probe.y, CellState.ElectronTail);
        builder.setCell(probe.x + 1, probe.y, CellState.ElectronHead);
      }
      const outProbe = andGate.probes.get('OUT')!;
      const shiftedOut = { ...outProbe, x: outProbe.x + 1 };
      let sim = builder.buildGrid();
      const hitTicks: number[] = [];
      for (let t = 1; t <= 80; t += 1) {
        sim = stepGrid(sim, 1);
        if (isProbeHigh(sim, shiftedOut)) {
          hitTicks.push(t);
        }
      }
      expect(hitTicks).toEqual(active.length === 2 ? [andGate.latencyTicks] : []);
      expect(sim.countStates().electronHead).toBe(0);
    }
  });

  it('verifies the full truth table and zero crosstalk of the Wireworld XOR gate', () => {
    const xorGate = createXorGate();

    expect(runGateWithInputs(xorGate, [])).toBe(false); // 0 XOR 0 = 0
    expect(runGateWithInputs(xorGate, ['A'])).toBe(true); // 1 XOR 0 = 1
    expect(runGateWithInputs(xorGate, ['B'])).toBe(true); // 0 XOR 1 = 1
    expect(runGateWithInputs(xorGate, ['A', 'B'])).toBe(false); // 1 XOR 1 = 0

    // Verify A=1, B=1 produces zero pulses at OUT across a 30-tick window
    const builder = new CircuitBuilder(xorGate.grid.width + 1, xorGate.grid.height);
    builder.stampGrid(xorGate.grid, 1, 0);
    for (const name of ['A', 'B'] as const) {
      const probe = xorGate.probes.get(name)!;
      builder.setCell(probe.x, probe.y, CellState.ElectronTail);
      builder.setCell(probe.x + 1, probe.y, CellState.ElectronHead);
    }
    const outProbe = xorGate.probes.get('OUT')!;
    const shiftedOut = { ...outProbe, x: outProbe.x + 1 };
    let sim = builder.buildGrid();
    for (let t = 1; t <= 30; t += 1) {
      sim = stepGrid(sim, 1);
      expect(isProbeHigh(sim, shiftedOut)).toBe(false);
    }
  });
});
