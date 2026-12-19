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
