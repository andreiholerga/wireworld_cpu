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
export { type CellStateCounts, Grid, MAX_GRID_DIMENSION } from './grid.ts';
