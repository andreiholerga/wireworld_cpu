/**
 * The four discrete cell states of the Wireworld cellular automaton.
 */
export const CellState = {
  Empty: 0,
  Conductor: 1,
  ElectronHead: 2,
  ElectronTail: 3,
} as const;

/**
 * Union type of all valid Wireworld cell state values.
 */
export type CellStateValue = (typeof CellState)[keyof typeof CellState];

/**
 * Checks whether a numeric value is a valid Wireworld {@link CellStateValue}.
 *
 * @param value - Integer candidate to validate.
 * @returns `true` if `value` is `0`, `1`, `2`, or `3`.
 */
export function isValidCellState(value: number): value is CellStateValue {
  return Number.isInteger(value) && value >= CellState.Empty && value <= CellState.ElectronTail;
}
