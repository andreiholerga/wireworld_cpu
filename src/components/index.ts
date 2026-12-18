/**
 * Layer 1b — Compiled Wireworld Digital Logic Components (Gates, Adders, Registers, ALU, CPU).
 *
 * @module components
 */
export {
  type AdderCircuit,
  createFullAdder,
  createHalfAdder,
  createWireCrossover,
} from './adders.ts';
export {
  type DiodeDirection,
  type GateCircuit,
  MAX_CLOCK_PERIOD,
  MIN_CLOCK_PERIOD,
  createAndGate,
  createClockGenerator,
  createDiode,
  createNotGate,
  createOrGate,
  createXorGate,
  isProbeHigh,
} from './gates.ts';
