import {
  type CpuInstruction,
  type CpuMnemonic,
  DEFAULT_RAM_SIZE,
  type RegisterIndex,
  type VonNeumannCpu,
  decodeInstruction,
  encodeInstruction,
} from '../components/index.ts';

/**
 * Error thrown during two-pass assembly when source syntax, labels, registers, or operand bounds
 * fail validation.
 */
export class AssemblerError extends Error {
  public readonly line: number;
  public readonly source: string;

  /**
   * Creates an {@link AssemblerError} pinpointing the offending 1-based line number.
   *
   * @param message - Human-readable diagnostic message.
   * @param line - 1-based source line number (`0` for program-level bounds errors).
   * @param source - Offending source line or snippet.
   */
  public constructor(message: string, line: number, source = '') {
    super(line > 0 ? `Line ${line}: ${message}` : message);
    this.name = 'AssemblerError';
    this.line = line;
    this.source = source;
  }
}

/**
 * Options controlling two-pass address layout in {@link assemble}.
 */
export interface AssembleOptions {
  readonly startAddress?: number;
  readonly ramSize?: number;
}

/**
 * One compiled instruction record returned in {@link AssembledProgram.lines}.
 */
export interface AssembledLine {
  readonly lineNumber: number;
  readonly address: number;
  readonly sourceText: string;
  readonly instruction: CpuInstruction;
  readonly bytes: readonly [number, number];
}

/**
 * Output of the two-pass Wireworld CPU assembler.
 */
export interface AssembledProgram {
  readonly startAddress: number;
  readonly bytes: Uint8Array;
  readonly labels: ReadonlyMap<string, number>;
  readonly lines: readonly AssembledLine[];
}

/**
 * Preset assembly program metadata used by tests and UI demo selectors.
 */
export interface PresetProgram {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly source: string;
}

interface ParsedPass1Line {
  readonly lineNumber: number;
  readonly address: number;
  readonly sourceText: string;
  readonly mnemonicToken: string;
  readonly operands: readonly string[];
}

const REGISTER_NAMES: Readonly<Record<string, RegisterIndex>> = {
  R0: 0,
  R1: 1,
  R2: 2,
  R3: 3,
};

const ALU_BINARY_MNEMONICS = new Set<CpuMnemonic>([
  'ADD',
  'SUB',
  'MUL',
  'DIV',
  'AND',
  'OR',
  'XOR',
]);

const LABEL_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Built-in verified assembly programs ready to assemble and execute on {@link VonNeumannCpu}.
 */
export const BUILTIN_PROGRAMS: readonly PresetProgram[] = [
  {
    id: 'add-store',
    title: 'Add & Store',
    description: 'Loads 19 and 23 into R0 and R1, adds them in the Wireworld ALU, and stores 42 at RAM[32].',
    source: [
      '; Add & Store demo',
      'LOAD R0, 19',
      'LOAD R1, 23',
      'ADD R0, R1',
      'MOV [32], R0',
      'HLT',
    ].join('\n'),
  },
  {
    id: 'mul-div',
    title: 'Multiply & Divide',
    description: 'Computes 6 * 7 = 42 and 42 / 5 = 8 inside Wireworld CA and stores outputs at RAM[32..33].',
    source: [
      '; Multiply & Divide demo',
      'LOAD R0, 6',
      'LOAD R1, 7',
      'MUL R0, R1',
      'MOV [32], R0',
      'LOAD R2, 5',
      'DIV R0, R2',
      'MOV [33], R0',
      'HLT',
    ].join('\n'),
  },
  {
    id: 'fibonacci',
    title: 'Fibonacci Sequence',
    description: 'Computes F(4) = 3 and F(5) = 5 in R0/R1 using a JZ/JMP loop and saves F(4) to RAM[42].',
    source: [
      '; Fibonacci Sequence demo (N = 4)',
      '  LOAD R0, 0',
      '  LOAD R1, 1',
      '  LOAD R2, 4',
      '  LOAD R3, 1',
      'loop:',
      '  MOV [40], R1',
      '  ADD R1, R0',
      '  MOV R0, [40]',
      '  SUB R2, R3',
      '  JZ done',
      '  JMP loop',
      'done:',
      '  MOV [42], R0',
      '  HLT',
    ].join('\n'),
  },
];

function stripComment(rawLine: string): string {
  const semiIdx = rawLine.indexOf(';');
  const hashIdx = rawLine.indexOf('#');
  const cut =
    semiIdx === -1
      ? hashIdx
      : hashIdx === -1
        ? semiIdx
        : Math.min(semiIdx, hashIdx);
  return (cut === -1 ? rawLine : rawLine.slice(0, cut)).trim();
}

function parseRegister(token: string, lineNumber: number, rawLine: string): RegisterIndex {
  const idx = REGISTER_NAMES[token.toUpperCase()];
  if (idx === undefined) {
    throw new AssemblerError(
      `Expected register R0..R3, got "${token}".`,
      lineNumber,
      rawLine,
    );
  }
  return idx;
}

function tryParseRegister(token: string): RegisterIndex | undefined {
  return REGISTER_NAMES[token.toUpperCase()];
}

function parseUnsignedByteLiteral(
  token: string,
  lineNumber: number,
  rawLine: string,
  maxExclusive = 256,
): number {
  const trimmed = token.trim();
  let parsed: number;
  if (/^0x[0-9a-fA-F]+$/.test(trimmed)) {
    parsed = Number.parseInt(trimmed.slice(2), 16);
  } else if (/^0b[01]+$/.test(trimmed)) {
    parsed = Number.parseInt(trimmed.slice(2), 2);
  } else if (/^-?\d+$/.test(trimmed)) {
    parsed = Number.parseInt(trimmed, 10);
  } else {
    throw new AssemblerError(
      `Invalid numeric literal "${token}".`,
      lineNumber,
      rawLine,
    );
  }

  if (!Number.isInteger(parsed) || parsed < 0 || parsed >= maxExclusive) {
    throw new AssemblerError(
      `Operand value ${parsed} out of range [0, ${maxExclusive - 1}].`,
      lineNumber,
      rawLine,
    );
  }
  return parsed;
}

function resolveAddressOrLabel(
  token: string,
  labels: ReadonlyMap<string, number>,
  ramSize: number,
  lineNumber: number,
  rawLine: string,
): number {
  const bracketMatch = /^\[(.+)\]$/.exec(token.trim());
  const inner = bracketMatch ? bracketMatch[1]!.trim() : token.trim();

  if (LABEL_PATTERN.test(inner)) {
    if (tryParseRegister(inner) !== undefined) {
      throw new AssemblerError(
        `Register "${inner}" cannot be used as an address or jump label.`,
        lineNumber,
        rawLine,
      );
    }
    const target = labels.get(inner);
    if (target === undefined) {
      throw new AssemblerError(
        `Undefined label "${inner}".`,
        lineNumber,
        rawLine,
      );
    }
    if (target >= ramSize) {
      throw new AssemblerError(
        `Label "${inner}" resolves to address ${target}, outside [0, ${ramSize - 1}].`,
        lineNumber,
        rawLine,
      );
    }
    return target;
  }

  return parseUnsignedByteLiteral(inner, lineNumber, rawLine, ramSize);
}

function encodeParsedLine(
  item: ParsedPass1Line,
  labels: ReadonlyMap<string, number>,
  ramSize: number,
): readonly [number, number] {
  const op = item.mnemonicToken.toUpperCase();
  const args = item.operands;

  const expectArgCount = (expected: number): void => {
    if (args.length !== expected) {
      throw new AssemblerError(
        `Instruction "${op}" expects ${expected} operand(s), got ${args.length}.`,
        item.lineNumber,
        item.sourceText,
      );
    }
  };

  if (op === 'NOP' || op === 'HLT') {
    expectArgCount(0);
    return encodeInstruction({ mnemonic: op });
  }

  if (op === 'NOT') {
    expectArgCount(1);
    const destReg = parseRegister(args[0]!, item.lineNumber, item.sourceText);
    return encodeInstruction({ mnemonic: 'NOT', destReg });
  }

  if (op === 'JMP' || op === 'JZ') {
    expectArgCount(1);
    const target = resolveAddressOrLabel(
      args[0]!,
      labels,
      ramSize,
      item.lineNumber,
      item.sourceText,
    );
    return encodeInstruction({ mnemonic: op, operand: target });
  }

  if (op === 'LOAD') {
    expectArgCount(2);
    const destReg = parseRegister(args[0]!, item.lineNumber, item.sourceText);
    const imm = parseUnsignedByteLiteral(args[1]!, item.lineNumber, item.sourceText);
    return encodeInstruction({ mnemonic: 'LOAD', destReg, operand: imm });
  }

  if (op === 'MOV') {
    expectArgCount(2);
    const left = args[0]!;
    const right = args[1]!;
    const leftMem = left.startsWith('[') && left.endsWith(']');
    const rightMem = right.startsWith('[') && right.endsWith(']');

    if (leftMem && rightMem) {
      throw new AssemblerError(
        'Memory-to-memory MOV is not supported; transfer via R0..R3.',
        item.lineNumber,
        item.sourceText,
      );
    }
    if (rightMem) {
      const destReg = parseRegister(left, item.lineNumber, item.sourceText);
      const addr = resolveAddressOrLabel(right, labels, ramSize, item.lineNumber, item.sourceText);
      return encodeInstruction({ mnemonic: 'MOV_RM', destReg, operand: addr });
    }
    if (leftMem) {
      const addr = resolveAddressOrLabel(left, labels, ramSize, item.lineNumber, item.sourceText);
      const srcReg = parseRegister(right, item.lineNumber, item.sourceText);
      return encodeInstruction({ mnemonic: 'MOV_MR', srcReg, operand: addr });
    }

    const destReg = parseRegister(left, item.lineNumber, item.sourceText);
    const maybeSrcReg = tryParseRegister(right);
    if (maybeSrcReg !== undefined) {
      return encodeInstruction({ mnemonic: 'MOV_RR', destReg, srcReg: maybeSrcReg });
    }
    const imm = parseUnsignedByteLiteral(right, item.lineNumber, item.sourceText);
    return encodeInstruction({ mnemonic: 'LOAD', destReg, operand: imm });
  }

  if (ALU_BINARY_MNEMONICS.has(op as CpuMnemonic)) {
    expectArgCount(2);
    const destReg = parseRegister(args[0]!, item.lineNumber, item.sourceText);
    const srcReg = parseRegister(args[1]!, item.lineNumber, item.sourceText);
    return encodeInstruction({ mnemonic: op as CpuMnemonic, destReg, srcReg });
  }

  throw new AssemblerError(
    `Unknown instruction mnemonic "${item.mnemonicToken}".`,
    item.lineNumber,
    item.sourceText,
  );
}

/**
 * Performs two-pass assembly of Wireworld CPU assembly text into 2-byte aligned machine code.
 *
 * Supports `;` / `#` comments, `label:` definitions, decimal / `0x` hex / `0b` binary literals,
 * `NOP`, `HLT`, `LOAD`, `MOV` (immediate, `[addr]`, register-to-register), `ADD`, `SUB`, `MUL`,
 * `DIV`, `AND`, `OR`, `XOR`, `NOT`, `JMP`, and `JZ`.
 *
 * @param source - Multi-line assembly source text.
 * @param options - Optional base address (`default 0`) and target RAM size (`default 256`).
 * @returns Compiled {@link AssembledProgram} containing machine bytes, label table, and listing.
 * @throws `AssemblerError` When syntax, labels, registers, or bounds are invalid.
 */
export function assemble(source: string, options: AssembleOptions = {}): AssembledProgram {
  const startAddress = options.startAddress ?? 0;
  const ramSize = options.ramSize ?? DEFAULT_RAM_SIZE;

  if (!Number.isInteger(ramSize) || ramSize < 2 || ramSize > 256) {
    throw new AssemblerError(`RAM size must be an integer in [2, 256], got ${ramSize}.`, 0, '');
  }
  if (!Number.isInteger(startAddress) || startAddress < 0 || startAddress >= ramSize) {
    throw new AssemblerError(
      `Start address must be an integer in [0, ${ramSize - 1}], got ${startAddress}.`,
      0,
      '',
    );
  }

  const rawLines = source.split(/\r?\n/);
  const labels = new Map<string, number>();
  const parsedPass1: ParsedPass1Line[] = [];
  let cursor = startAddress;

  // Pass 1: strip comments, collect label addresses, and tokenize instructions
  for (let i = 0; i < rawLines.length; i += 1) {
    const lineNumber = i + 1;
    const rawLine = rawLines[i]!;
    let clean = stripComment(rawLine);
    if (clean.length === 0) {
      continue;
    }

    const colonIdx = clean.indexOf(':');
    if (colonIdx !== -1) {
      const labelName = clean.slice(0, colonIdx).trim();
      if (!LABEL_PATTERN.test(labelName) || tryParseRegister(labelName) !== undefined) {
        throw new AssemblerError(
          `Invalid label name "${labelName}".`,
          lineNumber,
          rawLine,
        );
      }
      if (labels.has(labelName)) {
        throw new AssemblerError(
          `Duplicate label "${labelName}".`,
          lineNumber,
          rawLine,
        );
      }
      labels.set(labelName, cursor);
      clean = clean.slice(colonIdx + 1).trim();
      if (clean.length === 0) {
        continue;
      }
    }

    if (cursor + 2 > ramSize) {
      throw new AssemblerError(
        `Program exceeds ${ramSize}-byte RAM capacity at byte offset ${cursor}.`,
        lineNumber,
        rawLine,
      );
    }

    const firstSpace = clean.search(/\s/);
    const mnemonicToken = firstSpace === -1 ? clean : clean.slice(0, firstSpace);
    const operandTail = firstSpace === -1 ? '' : clean.slice(firstSpace + 1).trim();
    const operands =
      operandTail.length === 0
        ? []
        : operandTail.split(',').map((part) => part.trim());

    if (operands.some((op) => op.length === 0)) {
      throw new AssemblerError('Malformed operand list with empty operand.', lineNumber, rawLine);
    }

    parsedPass1.push({
      lineNumber,
      address: cursor,
      sourceText: clean,
      mnemonicToken,
      operands,
    });
    cursor += 2;
  }

  if (parsedPass1.length === 0) {
    throw new AssemblerError('Assembly program contains no instructions.', 0, source);
  }

  // Pass 2: resolve labels & encode every instruction to [opcodeByte, operandByte]
  const byteList: number[] = [];
  const lines: AssembledLine[] = [];

  for (const item of parsedPass1) {
    const bytes = encodeParsedLine(item, labels, ramSize);
    const instruction = decodeInstruction(bytes[0], bytes[1]);
    byteList.push(bytes[0], bytes[1]);
    lines.push({
      lineNumber: item.lineNumber,
      address: item.address,
      sourceText: item.sourceText,
      instruction,
      bytes,
    });
  }

  return {
    startAddress,
    bytes: new Uint8Array(byteList),
    labels,
    lines,
  };
}

/**
 * Assembles source text (if a string is given) and loads the resulting machine code into `cpu`.
 *
 * @param cpu - Target {@link VonNeumannCpu} instance.
 * @param programOrSource - Assembly source text or pre-assembled {@link AssembledProgram}.
 * @param startAddress - Load base address (defaults to `programOrSource.startAddress` or `0`).
 * @returns Compiled program metadata and Wireworld CA ticks spent loading RAM and `PC`.
 */
export function loadAssembledProgram(
  cpu: VonNeumannCpu,
  programOrSource: string | AssembledProgram,
  startAddress?: number,
): { readonly assembled: AssembledProgram; readonly loadTicks: number } {
  const assembled =
    typeof programOrSource === 'string'
      ? assemble(programOrSource, {
          startAddress: startAddress ?? 0,
          ramSize: cpu.ram.size,
        })
      : programOrSource;

  const baseAddr = startAddress ?? assembled.startAddress;
  const loadTicks = cpu.loadProgram(assembled.bytes, baseAddr);
  return { assembled, loadTicks };
}
