import { CellState, type CellStateValue } from './cellState.ts';
import { Grid } from './grid.ts';

/**
 * Supported Wireworld text pattern formats.
 */
export type PatternFormat = 'ascii' | 'rle';

const ASCII_CHAR_TO_STATE: Readonly<Record<string, CellStateValue>> = {
  '.': CellState.Empty,
  ' ': CellState.Empty,
  '#': CellState.Conductor,
  '@': CellState.ElectronHead,
  '~': CellState.ElectronTail,
};

const STATE_TO_ASCII_CHAR: Readonly<Record<CellStateValue, string>> = {
  [CellState.Empty]: '.',
  [CellState.Conductor]: '#',
  [CellState.ElectronHead]: '@',
  [CellState.ElectronTail]: '~',
};

const RLE_CHAR_TO_STATE: Readonly<Record<string, CellStateValue>> = {
  '.': CellState.Empty,
  b: CellState.Empty,
  A: CellState.ElectronHead,
  B: CellState.ElectronTail,
  C: CellState.Conductor,
};

const STATE_TO_RLE_CHAR: Readonly<Record<CellStateValue, string>> = {
  [CellState.Empty]: '.',
  [CellState.Conductor]: 'C',
  [CellState.ElectronHead]: 'A',
  [CellState.ElectronTail]: 'B',
};

const RLE_HEADER_REGEX =
  /^\s*x\s*=\s*(\d+)\s*,\s*y\s*=\s*(\d+)(?:\s*,\s*rule\s*=\s*([^\s,]+))?\s*$/i;

/**
 * Parses an ASCII Wireworld pattern into a bounded {@link Grid}.
 *
 * Character legend:
 * - `.` or space (` `): {@link CellState.Empty}
 * - `#`: {@link CellState.Conductor}
 * - `@`: {@link CellState.ElectronHead}
 * - `~`: {@link CellState.ElectronTail}
 *
 * @param source - Multi-line ASCII pattern string with uniform row widths.
 * @returns A validated {@link Grid} populated with the parsed cell states.
 * @throws `Error` When the pattern is empty, has inconsistent row widths, or contains invalid characters.
 * @throws `RangeError` When grid dimensions exceed allowed bounds.
 */
export function parseAsciiPattern(source: string): Grid {
  const normalized = source.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  if (lines.length === 0 || lines[0].length === 0) {
    throw new Error('ASCII pattern cannot be empty.');
  }

  const height = lines.length;
  const width = lines[0].length;
  const grid = new Grid(width, height);

  for (let y = 0; y < height; y += 1) {
    const line = lines[y];
    if (line.length !== width) {
      throw new Error(
        `Inconsistent ASCII row width at line ${y + 1}: expected ${width}, got ${line.length}.`,
      );
    }
    for (let x = 0; x < width; x += 1) {
      const ch = line[x];
      const state = ASCII_CHAR_TO_STATE[ch];
      if (state === undefined) {
        throw new Error(
          `Invalid ASCII pattern character "${ch}" at line ${y + 1}, column ${x + 1}.`,
        );
      }
      grid.set(x, y, state);
    }
  }

  return grid;
}

/**
 * Serializes a {@link Grid} into canonical multi-line ASCII Wireworld notation.
 *
 * Uses `.` (Empty), `#` (Conductor), `@` (ElectronHead), and `~` (ElectronTail).
 *
 * @param grid - Grid to serialize.
 * @returns Multi-line ASCII representation.
 */
export function serializeAsciiPattern(grid: Grid): string {
  const rows: string[] = [];
  for (let y = 0; y < grid.height; y += 1) {
    let row = '';
    for (let x = 0; x < grid.width; x += 1) {
      row += STATE_TO_ASCII_CHAR[grid.get(x, y)];
    }
    rows.push(row);
  }
  return rows.join('\n');
}

/**
 * Parses a Golly-compatible Wireworld RLE pattern into a bounded {@link Grid}.
 *
 * Supports `#` comment lines, `x = <w>, y = <h>[, rule = Wireworld]` headers,
 * run-length integers, `.`/`b` (Empty), `A` (ElectronHead), `B` (ElectronTail),
 * `C` (Conductor), `$` row breaks, and `!` termination.
 *
 * @param source - RLE pattern text.
 * @returns A validated {@link Grid} populated from the RLE stream.
 * @throws `Error` When the header, rule, token stream, or `!` terminator is invalid.
 * @throws `RangeError` When dimensions or run counts overflow the declared bounds.
 */
export function parseRlePattern(source: string): Grid {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let headerLineIndex = -1;
  let width = 0;
  let height = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const match = RLE_HEADER_REGEX.exec(trimmed);
    if (!match) {
      throw new Error(`Invalid RLE header at line ${i + 1}: "${trimmed}".`);
    }
    width = Number(match[1]);
    height = Number(match[2]);
    const rule = match[3];
    if (rule !== undefined && rule.toLowerCase() !== 'wireworld') {
      throw new Error(`Unsupported RLE rule "${rule}": expected "Wireworld".`);
    }
    headerLineIndex = i;
    break;
  }

  if (headerLineIndex === -1) {
    throw new Error('RLE pattern is missing an "x = ..., y = ..." header line.');
  }

  const grid = new Grid(width, height);
  const body = lines.slice(headerLineIndex + 1).join('');

  let x = 0;
  let y = 0;
  let runDigits = '';
  let terminated = false;

  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === ' ' || ch === '\t') {
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      runDigits += ch;
      continue;
    }

    const count = runDigits === '' ? 1 : Number(runDigits);
    runDigits = '';

    if (count < 1) {
      throw new RangeError(`RLE run count must be >= 1, got ${count}.`);
    }

    if (ch === '!') {
      terminated = true;
      break;
    }

    if (ch === '$') {
      y += count;
      x = 0;
      if (y > height) {
        throw new RangeError(`RLE row break exceeds declared height ${height}.`);
      }
      continue;
    }

    const state = RLE_CHAR_TO_STATE[ch];
    if (state === undefined) {
      throw new Error(`Invalid RLE token "${ch}" at body index ${i}.`);
    }

    if (y >= height) {
      throw new RangeError(`RLE cell data at row ${y} exceeds declared height ${height}.`);
    }
    if (x + count > width) {
      throw new RangeError(
        `RLE run of ${count} at (${x}, ${y}) exceeds declared width ${width}.`,
      );
    }

    for (let k = 0; k < count; k += 1) {
      grid.set(x + k, y, state);
    }
    x += count;
  }

  if (!terminated) {
    throw new Error('RLE pattern body is missing the "!" terminator.');
  }

  return grid;
}

/**
 * Encodes a run of identical RLE tokens, omitting the count prefix when `count === 1`.
 */
function formatRleRun(count: number, token: string): string {
  return count === 1 ? token : `${count}${token}`;
}

/**
 * Serializes a {@link Grid} into Golly-compatible Wireworld RLE notation.
 *
 * Trailing {@link CellState.Empty} cells on each row are omitted for compactness.
 *
 * @param grid - Grid to serialize.
 * @returns RLE string with `x = ..., y = ..., rule = Wireworld` header and `!` terminator.
 */
export function serializeRlePattern(grid: Grid): string {
  const header = `x = ${grid.width}, y = ${grid.height}, rule = Wireworld`;
  const rowStrings: string[] = [];

  for (let y = 0; y < grid.height; y += 1) {
    let lastNonEmpty = -1;
    for (let x = grid.width - 1; x >= 0; x -= 1) {
      if (grid.get(x, y) !== CellState.Empty) {
        lastNonEmpty = x;
        break;
      }
    }

    let encodedRow = '';
    if (lastNonEmpty >= 0) {
      let currentState = grid.get(0, y);
      let runLength = 1;
      for (let x = 1; x <= lastNonEmpty; x += 1) {
        const nextState = grid.get(x, y);
        if (nextState === currentState) {
          runLength += 1;
        } else {
          encodedRow += formatRleRun(runLength, STATE_TO_RLE_CHAR[currentState]);
          currentState = nextState;
          runLength = 1;
        }
      }
      encodedRow += formatRleRun(runLength, STATE_TO_RLE_CHAR[currentState]);
    }
    rowStrings.push(encodedRow);
  }

  return `${header}\n${rowStrings.join('$')}!`;
}

/**
 * Parses a Wireworld pattern in either ASCII or RLE format.
 *
 * When `format` is omitted, RLE is selected if the first non-empty, non-comment line
 * begins with an `x = ...` header; otherwise ASCII parsing is used.
 *
 * @param source - Pattern text to parse.
 * @param format - Optional explicit format (`"ascii"` or `"rle"`).
 * @returns Parsed {@link Grid}.
 * @throws `Error` When `source` is malformed or `format` is invalid.
 * @throws `RangeError` When dimensions or RLE counts exceed bounds.
 */
export function parsePattern(source: string, format?: PatternFormat): Grid {
  if (format === 'ascii') {
    return parseAsciiPattern(source);
  }
  if (format === 'rle') {
    return parseRlePattern(source);
  }

  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    if (/^x\s*=/i.test(trimmed)) {
      return parseRlePattern(source);
    }
    break;
  }
  return parseAsciiPattern(source);
}
