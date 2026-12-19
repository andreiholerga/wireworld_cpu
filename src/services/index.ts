/**
 * Layer 2 — Validation, Assembler & CPU Simulator Services.
 *
 * @module services
 */
export { getAppMetadata, type AppMetadata } from './appMetadata.ts';
export {
  type AssembleOptions,
  type AssembledLine,
  type AssembledProgram,
  AssemblerError,
  BUILTIN_PROGRAMS,
  type PresetProgram,
  assemble,
  loadAssembledProgram,
} from './assembler.ts';
export {
  PLAYGROUND_COMPONENTS,
  type PlaygroundComponentId,
  type PlaygroundComponentSpec,
  type PlaygroundInputs,
  type PlaygroundInstance,
  buildPlaygroundInstance,
  parsePlaygroundByte,
} from './playgroundService.ts';
export {
  type ServiceActionResult,
  SimulatorService,
  type SimulatorServiceSnapshot,
} from './simulatorService.ts';
export {
  type ValidationErrorCode,
  type ValidationIssue,
  type ValidationResult,
  classifyAssemblerError,
  formatValidationIssue,
  parseByteInput,
  parseRamAddressInput,
  validateAssemblySource,
  validateStepCount,
} from './validation.ts';
