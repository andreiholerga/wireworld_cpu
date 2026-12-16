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

/**
 * Ordered list of all four valid Wireworld cell states.
 */
export const ALL_CELL_STATES: readonly CellStateValue[] = [
  CellState.Empty,
  CellState.Conductor,
  CellState.ElectronHead,
  CellState.ElectronTail,
];

const CELL_STATE_NAMES: Readonly<Record<CellStateValue, string>> = {
  [CellState.Empty]: 'Empty',
  [CellState.Conductor]: 'Conductor',
  [CellState.ElectronHead]: 'ElectronHead',
  [CellState.ElectronTail]: 'ElectronTail',
};

/**
 * Validates that a numeric value is a legal Wireworld {@link CellStateValue}.
 *
 * @param value - Numeric candidate to validate.
 * @param label - Optional label used in validation error messages.
 * @returns The validated {@link CellStateValue}.
 * @throws `RangeError` When `value` is not an integer in `[0, 3]`.
 */
export function assertValidCellState(value: number, label = 'cell state'): CellStateValue {
  if (!isValidCellState(value)) {
    throw new RangeError(`Invalid ${label}: expected integer in [0, 3], got ${String(value)}.`);
  }
  return value;
}

/**
 * Returns the human-readable name for a Wireworld {@link CellStateValue}.
 *
 * @param state - Validated Wireworld cell state.
 * @returns Canonical state name (`Empty`, `Conductor`, `ElectronHead`, or `ElectronTail`).
 * @throws `RangeError` When `state` is not a valid Wireworld cell state.
 */
export function getCellStateName(state: CellStateValue): string {
  const validated = assertValidCellState(state);
  return CELL_STATE_NAMES[validated];
}
