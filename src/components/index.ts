/**
 * Layer 1b — Compiled Wireworld Digital Logic Components (Gates, Adders, Registers, ALU, CPU).
 *
 * @module components
 */
export {
  type DiodeDirection,
  type GateCircuit,
  MAX_CLOCK_PERIOD,
  MIN_CLOCK_PERIOD,
  createClockGenerator,
  createDiode,
  createNotGate,
  createOrGate,
  isProbeHigh,
} from './gates.ts';
