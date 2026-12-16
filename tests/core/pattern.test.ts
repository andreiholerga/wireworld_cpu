import { describe, expect, it } from 'vitest';
import { CellState } from '../../src/core/cellState.ts';
import { Grid } from '../../src/core/grid.ts';
import {
  parseAsciiPattern,
  parsePattern,
  parseRlePattern,
  serializeAsciiPattern,
  serializeRlePattern,
} from '../../src/core/pattern.ts';

describe('core/pattern', () => {
  it('parses and serializes ASCII patterns including trailing newline and spaces', () => {
    const ascii = ['.@~#', ' # .', '.# .', ''].join('\r\n');
    const grid = parseAsciiPattern(ascii);

    expect(grid.width).toBe(4);
    expect(grid.height).toBe(3);
    expect(grid.get(0, 0)).toBe(CellState.Empty);
    expect(grid.get(1, 0)).toBe(CellState.ElectronHead);
    expect(grid.get(2, 0)).toBe(CellState.ElectronTail);
    expect(grid.get(3, 0)).toBe(CellState.Conductor);
    expect(grid.get(0, 1)).toBe(CellState.Empty);
    expect(grid.get(1, 1)).toBe(CellState.Conductor);

    const serialized = serializeAsciiPattern(grid);
    expect(serialized).toBe(['.@~#', '.#..', '.#..'].join('\n'));
    expect(parseAsciiPattern(serialized).equals(grid)).toBe(true);
  });

  it('rejects empty, jagged, or invalid-character ASCII patterns', () => {
    expect(() => parseAsciiPattern('')).toThrow(/empty/i);
    expect(() => parseAsciiPattern('#.\n#')).toThrow(/row width/i);
    expect(() => parseAsciiPattern('#X\n..')).toThrow(/character "X"/);
  });

  it('parses and round-trips Golly-style Wireworld RLE patterns', () => {
    const rle = [
      '#N Wireworld clock loop',
      '#C 5x3 rounded loop',
      'x = 5, y = 3, rule = Wireworld',
      '.BAC$C3.C$.3C!',
    ].join('\n');

    const grid = parseRlePattern(rle);
    expect(grid.width).toBe(5);
    expect(grid.height).toBe(3);
    expect(grid.get(1, 0)).toBe(CellState.ElectronTail);
    expect(grid.get(2, 0)).toBe(CellState.ElectronHead);
    expect(grid.get(3, 0)).toBe(CellState.Conductor);
    expect(grid.get(0, 1)).toBe(CellState.Conductor);
    expect(grid.get(4, 1)).toBe(CellState.Conductor);
    expect(grid.get(2, 2)).toBe(CellState.Conductor);

    const encoded = serializeRlePattern(grid);
    expect(encoded).toBe('x = 5, y = 3, rule = Wireworld\n.BAC$C3.C$.3C!');
    expect(parseRlePattern(encoded).equals(grid)).toBe(true);

    // Also accepts `b` for empty, tabs/spaces in body, empty rows, and omitted rule
    const compact = 'x = 3, y = 3\n b2C\t2$3A!';
    const compactGrid = parseRlePattern(compact);
    expect(compactGrid.get(0, 0)).toBe(CellState.Empty);
    expect(compactGrid.get(1, 0)).toBe(CellState.Conductor);
    expect(compactGrid.get(2, 0)).toBe(CellState.Conductor);
    expect(compactGrid.get(0, 1)).toBe(CellState.Empty);
    expect(compactGrid.get(2, 2)).toBe(CellState.ElectronHead);
  });

  it('rejects malformed RLE headers, rules, counts, overflows, and tokens', () => {
    expect(() => parseRlePattern('# only comments\n   ')).toThrow(/missing/i);
    expect(() => parseRlePattern('width = 3, height = 3\n...!')).toThrow(/Invalid RLE header/);
    expect(() => parseRlePattern('x = 3, y = 3, rule = B3/S23\n...!')).toThrow(/Unsupported RLE rule/);
    expect(() => parseRlePattern('x = 3, y = 3\n0C!')).toThrow(RangeError);
    expect(() => parseRlePattern('x = 3, y = 3\n4$!')).toThrow(RangeError);
    expect(() => parseRlePattern('x = 3, y = 2\n$$C!')).toThrow(RangeError);
    expect(() => parseRlePattern('x = 3, y = 2\n4C!')).toThrow(RangeError);
    expect(() => parseRlePattern('x = 3, y = 2\nC?C!')).toThrow(/Invalid RLE token/);
    expect(() => parseRlePattern('x = 3, y = 2\nCCC')).toThrow(/missing the "!"/i);
  });

  it('auto-detects or explicitly selects pattern format in parsePattern', () => {
    const asciiGrid = parsePattern('.#@~', 'ascii');
    expect(asciiGrid.get(1, 0)).toBe(CellState.Conductor);

    const rleInput = '# comment\n\nx = 2, y = 1\nAC!';
    const rleAuto = parsePattern(rleInput);
    expect(rleAuto.get(0, 0)).toBe(CellState.ElectronHead);
    expect(rleAuto.get(1, 0)).toBe(CellState.Conductor);

    const rleExplicit = parsePattern(rleInput, 'rle');
    expect(rleExplicit.equals(rleAuto)).toBe(true);

    const asciiAuto = parsePattern('#@#\n.~.');
    expect(asciiAuto.equals(Grid.fromCells(3, 2, [1, 2, 1, 0, 3, 0]))).toBe(true);
  });
});
