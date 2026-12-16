/**
 * Layer 1 — Wireworld Cellular Automaton Engine & Circuit Core.
 *
 * @module core
 */
export {
  ALL_CELL_STATES,
  CellState,
  type CellStateValue,
  assertValidCellState,
  getCellStateName,
  isValidCellState,
} from './cellState.ts';
export {
  type BuiltCircuit,
  CircuitBuilder,
  type ModuleRegion,
  type Point,
  type ProbeDirection,
  type SignalProbe,
  type StampOptions,
  type WireAxisOrder,
} from './circuitBuilder.ts';
export { type CellStateCounts, Grid, MAX_GRID_DIMENSION } from './grid.ts';
export {
  type PatternFormat,
  parseAsciiPattern,
  parsePattern,
  parseRlePattern,
  serializeAsciiPattern,
  serializeRlePattern,
} from './pattern.ts';
export {
  MAX_STEP_COUNT,
  WireworldSimulator,
  countElectronHeadNeighbors,
  stepGrid,
  stepGridInto,
} from './simulator.ts';
