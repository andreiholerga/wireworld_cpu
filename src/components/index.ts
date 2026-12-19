/**
 * Layer 1b — Compiled Wireworld Digital Logic Components (Gates, Adders, Registers, ALU, CPU).
 *
 * @module components
 */
export {
  type AdderCircuit,
  assertUint8,
  createFullAdder,
  createHalfAdder,
  createRippleCarryAdder8,
  createSubtractor8,
  createWireCrossover,
  drawSerpentineDelay,
  readByteProbes,
  splitVerticalSymmetric,
} from './adders.ts';
export {
  type AluCircuit,
  type ArithmeticCircuits,
  type DivideResult,
  type MultiplyResult,
  collectByteInputNames,
  createMultiplierStage8,
  createZeroDetector8,
  divide8WithWireworld,
  isZeroWithWireworld,
  multiply8WithWireworld,
  runCircuitOnce,
} from './alu.ts';
export {
  ALU_OPCODES,
  type AluCircuitBundle,
  type AluFlags,
  type AluOpcode,
  type AluResult,
  ExecutionUnit,
  type LogicOpcode,
  type LogicUnitCircuit,
  type RegisterIndex,
  assertRegisterIndex,
  assertValidAluOpcode,
  createAluCircuitBundle,
  createLogicUnit8,
  isValidAluOpcode,
} from './eu.ts';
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
export {
  type AddressMatchResult,
  type BiuCircuitBundle,
  type BusDirection,
  BusInterfaceUnit,
  type BusTransferRecord,
  DEFAULT_RAM_SIZE,
  type MemoryTransferResult,
  type MovTransferResult,
  RamBank,
  type RegisterReadResult,
  WireworldRegister8,
  assertMemoryAddress,
  createBiuCircuitBundle,
  matchAddressWithWireworld,
} from './memory.ts';
export {
  REGISTER_8_READ_LATENCY,
  REGISTER_BIT_READ_LATENCY,
  REGISTER_LOOP_PERIOD,
  type RegisterCircuit,
  type RegisterCycleInputs,
  createRegister8,
  createRegisterBit,
  isRegisterBitOutputHigh,
  pulseRegister8,
  readRegister8Outputs,
} from './register.ts';
