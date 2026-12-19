import { DEFAULT_RAM_SIZE } from '../components/index.ts';
import { type AssembledProgram, AssemblerError, assemble } from './assembler.ts';

/**
 * Machine-readable diagnostic codes emitted across Layer 2 validation & simulation services.
 */
export type ValidationErrorCode =
  | 'EMPTY_ASM'
  | 'MALFORMED_ASM'
  | 'INVALID_OPCODE'
  | 'OUT_OF_BOUNDS_RAM'
  | 'INVALID_BYTE'
  | 'INVALID_STEP_COUNT'
  | 'DIVIDE_BY_ZERO'
  | 'RUNTIME_ERROR';

/**
 * Structured non-crashing diagnostic banner item returned by validators and {@link SimulatorService}.
 */
export interface ValidationIssue {
  readonly code: ValidationErrorCode;
  readonly message: string;
  readonly line?: number;
}

/**
 * Discriminated union returned by non-throwing validators.
 */
export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issue: ValidationIssue };

function parseIntegerLiteral(raw: string | number): number | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) ? raw : null;
  }
  const trimmed = raw.trim();
  if (/^0x[0-9a-fA-F]+$/.test(trimmed)) {
    return Number.parseInt(trimmed.slice(2), 16);
  }
  if (/^0b[01]+$/.test(trimmed)) {
    return Number.parseInt(trimmed.slice(2), 2);
  }
  if (/^-?\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  return null;
}

/**
 * Parses and validates an unsigned 8-bit integer (`0..255`) from numeric or literal string input
 * without throwing.
 *
 * @param raw - Number or decimal/`0x`/`0b` string input.
 * @param label - Human-readable field label for diagnostic messages.
 * @returns {@link ValidationResult} holding the validated byte or an `'INVALID_BYTE'` issue.
 */
export function parseByteInput(raw: string | number, label = 'Value'): ValidationResult<number> {
  const parsed = parseIntegerLiteral(raw);
  if (parsed === null || parsed < 0 || parsed > 255) {
    return {
      ok: false,
      issue: {
        code: 'INVALID_BYTE',
        message: `${label} must be an integer in [0, 255] (got "${String(raw)}").`,
      },
    };
  }
  return { ok: true, value: parsed };
}

/**
 * Parses and validates a RAM address within `[0, ramSize - 1]` without throwing.
 *
 * @param raw - Candidate address as number or decimal/`0x`/`0b` string.
 * @param ramSize - Addressable RAM capacity in bytes (`1..256`, default `256`).
 * @returns {@link ValidationResult} holding the validated address or an `'OUT_OF_BOUNDS_RAM'` issue.
 */
export function parseRamAddressInput(
  raw: string | number,
  ramSize: number = DEFAULT_RAM_SIZE,
): ValidationResult<number> {
  if (!Number.isInteger(ramSize) || ramSize < 1 || ramSize > 256) {
    return {
      ok: false,
      issue: {
        code: 'OUT_OF_BOUNDS_RAM',
        message: `RAM capacity must be an integer in [1, 256], got ${String(ramSize)}.`,
      },
    };
  }
  const parsed = parseIntegerLiteral(raw);
  if (parsed === null || parsed < 0 || parsed >= ramSize) {
    return {
      ok: false,
      issue: {
        code: 'OUT_OF_BOUNDS_RAM',
        message: `RAM address must be an integer in [0, ${ramSize - 1}] (got "${String(raw)}").`,
      },
    };
  }
  return { ok: true, value: parsed };
}

/**
 * Validates that a simulation step/cycle count is an integer within `[1, maxLimit]`.
 *
 * @param steps - Requested tick or instruction cycle count.
 * @param maxLimit - Maximum permitted batch budget (default `10000`).
 * @returns {@link ValidationResult} holding the validated positive integer count.
 */
export function validateStepCount(steps: number, maxLimit = 10_000): ValidationResult<number> {
  if (!Number.isInteger(steps) || steps < 1 || steps > maxLimit) {
    return {
      ok: false,
      issue: {
        code: 'INVALID_STEP_COUNT',
        message: `Step count must be an integer in [1, ${maxLimit}], got ${String(steps)}.`,
      },
    };
  }
  return { ok: true, value: steps };
}

/**
 * Classifies an error thrown during assembly into a structured {@link ValidationIssue}.
 *
 * @param error - Unknown caught error value.
 * @returns Classified {@link ValidationIssue}.
 */
export function classifyAssemblerError(error: unknown): ValidationIssue {
  if (error instanceof AssemblerError) {
    const msg = error.message;
    let code: ValidationErrorCode = 'MALFORMED_ASM';
    if (/contains no instructions/i.test(msg)) {
      code = 'EMPTY_ASM';
    } else if (/Unknown instruction mnemonic/i.test(msg)) {
      code = 'INVALID_OPCODE';
    } else if (/RAM|Start address|out of range \[0, \d+\]/i.test(msg)) {
      code = 'OUT_OF_BOUNDS_RAM';
    }
    return error.line > 0 ? { code, message: msg, line: error.line } : { code, message: msg };
  }

  return {
    code: 'RUNTIME_ERROR',
    message: error instanceof Error ? error.message : String(error),
  };
}

/**
 * Safely validates and assembles assembly source text without throwing, returning either the
 * compiled {@link AssembledProgram} or a structured {@link ValidationIssue}.
 *
 * @param source - Multi-line assembly source text.
 * @param ramSize - Target RAM capacity in bytes (default `256`).
 * @param startAddress - Initial RAM load offset (default `0`).
 * @returns {@link ValidationResult} with compiled bytes or diagnostic issue.
 */
export function validateAssemblySource(
  source: string,
  ramSize: number = DEFAULT_RAM_SIZE,
  startAddress = 0,
): ValidationResult<AssembledProgram> {
  try {
    const assembled = assemble(source, { startAddress, ramSize });
    return { ok: true, value: assembled };
  } catch (error) {
    return {
      ok: false,
      issue: classifyAssemblerError(error),
    };
  }
}

/**
 * Formats a {@link ValidationIssue} into a single-line human-readable error banner string.
 *
 * @param issue - Diagnostic issue to format.
 * @returns Formatted error banner message.
 */
export function formatValidationIssue(issue: ValidationIssue): string {
  return `[${issue.code}] ${issue.message}`;
}
