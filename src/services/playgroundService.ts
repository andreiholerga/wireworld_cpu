import {
  REGISTER_8_READ_LATENCY,
  REGISTER_LOOP_PERIOD,
  assertUint8,
  collectByteInputNames,
  createAndGate,
  createFullAdder,
  createHalfAdder,
  createNotGate,
  createOrGate,
  createRegister8,
  createRippleCarryAdder8,
  createXorGate,
  isProbeHigh,
  readByteProbes,
} from '../components/index.ts';
import {
  type BuiltCircuit,
  CellState,
  CircuitBuilder,
  type Grid,
  WireworldSimulator,
} from '../core/index.ts';
import { parseByteInput } from './validation.ts';

/**
 * Identifier of an isolated hardware building block inspectable in the Component Playground.
 */
export type PlaygroundComponentId =
  | 'not'
  | 'and'
  | 'or'
  | 'xor'
  | 'half-adder'
  | 'full-adder'
  | 'adder8'
  | 'register8';

/**
 * Metadata describing an entry in {@link PLAYGROUND_COMPONENTS}.
 */
export interface PlaygroundComponentSpec {
  readonly id: PlaygroundComponentId;
  readonly name: string;
  readonly category: 'Gate' | 'Adder' | 'Memory';
  readonly description: string;
  readonly latencyTicks: number;
}

/**
 * User-configurable input stimuli for building an isolated Playground simulation.
 */
export interface PlaygroundInputs {
  readonly bitA: boolean;
  readonly bitB: boolean;
  readonly carryIn: boolean;
  readonly byteA: number;
  readonly byteB: number;
  readonly writeEnable: boolean;
  readonly readEnable: boolean;
}

/**
 * Compiled interactive Playground circuit ready for live simulation and output probing.
 */
export interface PlaygroundInstance {
  readonly spec: PlaygroundComponentSpec;
  readonly circuit: BuiltCircuit;
  readonly initialGrid: Grid;
  readonly targetTicks: number;
  readonly summarizeOutputs: (grid: Grid) => string;
}

/**
 * Ordered catalog of Wireworld hardware primitives inspectable in isolation.
 */
export const PLAYGROUND_COMPONENTS: readonly PlaygroundComponentSpec[] = [
  {
    id: 'not',
    name: 'NOT Gate',
    category: 'Gate',
    description: 'Inverts A using a synchronized Wireworld CLK beam (OUT = CLK AND NOT A).',
    latencyTicks: 18,
  },
  {
    id: 'and',
    name: 'AND Gate',
    category: 'Gate',
    description: 'Coincident pulse detector producing an output electron only when A = 1 and B = 1.',
    latencyTicks: 24,
  },
  {
    id: 'or',
    name: 'OR Gate',
    category: 'Gate',
    description: 'Merges A and B beams through asymmetric diodes (OUT = A OR B).',
    latencyTicks: 12,
  },
  {
    id: 'xor',
    name: 'XOR Gate',
    category: 'Gate',
    description: 'Destructive interference gate canceling coincident A and B electrons (OUT = A XOR B).',
    latencyTicks: 16,
  },
  {
    id: 'half-adder',
    name: 'Half-Adder',
    category: 'Adder',
    description: 'Computes single-bit SUM = A XOR B and CARRY = A AND B.',
    latencyTicks: 112,
  },
  {
    id: 'full-adder',
    name: 'Full-Adder',
    category: 'Adder',
    description: 'Combines A, B, and CIN inside Wireworld CA to output SUM and COUT.',
    latencyTicks: 307,
  },
  {
    id: 'adder8',
    name: '8-bit Ripple-Carry Adder',
    category: 'Adder',
    description: 'Chains 8 planar Wireworld Full-Adders (A + B -> 8-bit S + COUT).',
    latencyTicks: 8173,
  },
  {
    id: 'register8',
    name: '8-bit Clocked Register',
    category: 'Memory',
    description: 'Holds an 8-bit value inside circulating Q0..Q7 electron loops (D0..D7, WE, RE -> OUT0..OUT7).',
    latencyTicks: REGISTER_8_READ_LATENCY + 2 * REGISTER_LOOP_PERIOD,
  },
];

function stampShiftedWithInputs(
  circuit: BuiltCircuit,
  activeInputNames: readonly string[],
): { readonly shifted: BuiltCircuit; readonly grid: Grid } {
  const builder = new CircuitBuilder(circuit.grid.width + 1, circuit.grid.height);
  builder.stampGrid(circuit.grid, 1, 0);

  const probes = new Map(
    Array.from(circuit.probes.entries()).map(([k, p]) => [k, { ...p, x: p.x + 1 }]),
  );

  for (const name of activeInputNames) {
    const orig = circuit.probes.get(name);
    if (orig) {
      builder.setCell(orig.x, orig.y, CellState.ElectronTail);
      builder.setCell(orig.x + 1, orig.y, CellState.ElectronHead);
    }
  }

  const built = builder.build();
  return {
    shifted: {
      grid: built.grid,
      probes,
      regions: circuit.regions,
    },
    grid: built.grid,
  };
}

/**
 * Compiles an isolated Wireworld gate, adder, or 8-bit register with live input pulses ready for
 * visual stepping inside `ComponentPlayground`.
 *
 * @param id - Target component identifier from {@link PLAYGROUND_COMPONENTS}.
 * @param inputs - Stimulus values (`bitA`, `bitB`, `carryIn`, `byteA`, `byteB`, `writeEnable`, `readEnable`).
 * @returns {@link PlaygroundInstance} with shifted probes, seeded {@link Grid}, and output decoder.
 * @throws `RangeError` When numeric byte inputs are outside `[0, 255]`.
 */
export function buildPlaygroundInstance(
  id: PlaygroundComponentId,
  inputs: PlaygroundInputs,
): PlaygroundInstance {
  const spec = PLAYGROUND_COMPONENTS.find((c) => c.id === id);
  if (!spec) {
    throw new Error(`Unknown playground component "${String(id)}".`);
  }

  if (id === 'not' || id === 'and' || id === 'or' || id === 'xor') {
    const gate =
      id === 'not'
        ? createNotGate()
        : id === 'and'
          ? createAndGate()
          : id === 'or'
            ? createOrGate()
            : createXorGate();

    const activeInputs: string[] = id === 'not' ? ['CLK'] : [];
    if (inputs.bitA) {
      activeInputs.push('A');
    }
    if (id !== 'not' && inputs.bitB) {
      activeInputs.push('B');
    }

    const { shifted, grid } = stampShiftedWithInputs(gate, activeInputs);
    return {
      spec,
      circuit: shifted,
      initialGrid: grid,
      targetTicks: gate.latencyTicks,
      summarizeOutputs: (currentGrid) => {
        const out = isProbeHigh(currentGrid, shifted.probes.get('OUT')!) ? 1 : 0;
        return `OUT = ${out}`;
      },
    };
  }

  if (id === 'half-adder') {
    const ha = createHalfAdder();
    const activeInputs: string[] = [];
    if (inputs.bitA) activeInputs.push('A');
    if (inputs.bitB) activeInputs.push('B');
    const { shifted, grid } = stampShiftedWithInputs(ha, activeInputs);
    return {
      spec,
      circuit: shifted,
      initialGrid: grid,
      targetTicks: ha.latencyTicks,
      summarizeOutputs: (currentGrid) => {
        const s = isProbeHigh(currentGrid, shifted.probes.get('SUM')!) ? 1 : 0;
        const c = isProbeHigh(currentGrid, shifted.probes.get('CARRY')!) ? 1 : 0;
        return `SUM = ${s}, CARRY = ${c}`;
      },
    };
  }

  if (id === 'full-adder') {
    const fa = createFullAdder();
    const activeInputs: string[] = [];
    if (inputs.bitA) activeInputs.push('A');
    if (inputs.bitB) activeInputs.push('B');
    if (inputs.carryIn) activeInputs.push('CIN');
    const { shifted, grid } = stampShiftedWithInputs(fa, activeInputs);
    return {
      spec,
      circuit: shifted,
      initialGrid: grid,
      targetTicks: fa.latencyTicks,
      summarizeOutputs: (currentGrid) => {
        const s = isProbeHigh(currentGrid, shifted.probes.get('SUM')!) ? 1 : 0;
        const cout = isProbeHigh(currentGrid, shifted.probes.get('COUT')!) ? 1 : 0;
        return `SUM = ${s}, COUT = ${cout}`;
      },
    };
  }

  if (id === 'adder8') {
    const adder8 = createRippleCarryAdder8();
    const a = assertUint8(inputs.byteA, 'Adder operand A');
    const b = assertUint8(inputs.byteB, 'Adder operand B');
    const activeInputs: string[] = [];
    collectByteInputNames('A', a, activeInputs);
    collectByteInputNames('B', b, activeInputs);
    const { shifted, grid } = stampShiftedWithInputs(adder8, activeInputs);
    return {
      spec,
      circuit: shifted,
      initialGrid: grid,
      targetTicks: adder8.latencyTicks,
      summarizeOutputs: (currentGrid) => {
        const s = readByteProbes(currentGrid, shifted, 'S');
        const cout = isProbeHigh(currentGrid, shifted.probes.get('COUT')!) ? 1 : 0;
        const total = s + (cout ? 256 : 0);
        return `S = ${s} (0x${s.toString(16).padStart(2, '0').toUpperCase()}), COUT = ${cout}, Sum = ${total}`;
      },
    };
  }

  // register8: seed WE + DATA at tick 0, then automatically advance 2*P and pulse RE=1 so user sees both latch & readout
  const reg8 = createRegister8();
  const data = assertUint8(inputs.byteA, 'Register DATA');
  const sim = new WireworldSimulator(reg8.grid);
  if (inputs.writeEnable) {
    const activeWrite: string[] = ['WE'];
    collectByteInputNames('D', data, activeWrite);
    for (const name of activeWrite) {
      const p = reg8.probes.get(name)!;
      sim.current.set(p.x, p.y, CellState.ElectronTail);
      sim.current.set(p.x + 1, p.y, CellState.ElectronHead);
    }
  }
  if (inputs.readEnable) {
    sim.step(2 * REGISTER_LOOP_PERIOD);
    const reProbe = reg8.probes.get('RE')!;
    sim.current.set(reProbe.x, reProbe.y, CellState.ElectronTail);
    sim.current.set(reProbe.x + 1, reProbe.y, CellState.ElectronHead);
  }

  const seededGrid = sim.snapshot();
  return {
    spec,
    circuit: reg8,
    initialGrid: seededGrid,
    targetTicks: reg8.readLatencyTicks,
    summarizeOutputs: (currentGrid) => {
      const out = readByteProbes(currentGrid, reg8, 'OUT');
      return `OUT = ${out} (0x${out.toString(16).padStart(2, '0').toUpperCase()})`;
    },
  };
}

/**
 * Safely parses a Playground byte field without throwing, returning `fallback` + diagnostic string
 * if invalid.
 */
export function parsePlaygroundByte(
  raw: string,
  label: string,
): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly message: string } {
  const res = parseByteInput(raw, label);
  return res.ok ? { ok: true, value: res.value } : { ok: false, message: res.issue.message };
}
