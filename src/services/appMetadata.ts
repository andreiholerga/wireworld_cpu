/**
 * Application metadata describing the Wireworld CPU simulator.
 */
export interface AppMetadata {
  readonly name: string;
  readonly version: string;
}

/**
 * Returns static metadata for the Wireworld Von Neumann CPU simulator.
 */
export function getAppMetadata(): AppMetadata {
  return {
    name: 'Wireworld Von Neumann CPU',
    version: '0.1.0',
  };
}
