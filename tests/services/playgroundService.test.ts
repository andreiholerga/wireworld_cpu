import { describe, expect, it } from 'vitest';
import { stepGrid } from '../../src/core/index.ts';
import {
  PLAYGROUND_COMPONENTS,
  type PlaygroundInputs,
  buildPlaygroundInstance,
  parsePlaygroundByte,
} from '../../src/services/index.ts';

const DEFAULT_INPUTS: PlaygroundInputs = {
  bitA: true,
  bitB: false,
  carryIn: true,
  byteA: 170,
  byteB: 100,
  writeEnable: true,
  readEnable: true,
};

describe('services/playgroundService', () => {
  it('builds and verifies gates and adders in isolation via PlaygroundInstance', () => {
    expect(PLAYGROUND_COMPONENTS.map((c) => c.id)).toEqual([
      'not',
      'and',
      'or',
      'xor',
      'half-adder',
      'full-adder',
      'adder8',
      'register8',
    ]);

    const checkCase = (
      id: (typeof PLAYGROUND_COMPONENTS)[number]['id'],
      inputs: Partial<PlaygroundInputs>,
      expected: string,
    ) => {
      const instance = buildPlaygroundInstance(id, { ...DEFAULT_INPUTS, ...inputs });
      const outGrid = stepGrid(instance.initialGrid, instance.targetTicks);
      expect(instance.summarizeOutputs(outGrid)).toBe(expected);
    };

    checkCase('not', { bitA: true }, 'OUT = 0');
    checkCase('not', { bitA: false }, 'OUT = 1');
    checkCase('and', { bitA: true, bitB: true }, 'OUT = 1');
    checkCase('and', { bitA: false, bitB: false }, 'OUT = 0');
    checkCase('or', { bitA: false, bitB: true }, 'OUT = 1');
    checkCase('or', { bitA: false, bitB: false }, 'OUT = 0');
    checkCase('xor', { bitA: true, bitB: true }, 'OUT = 0');
    checkCase('xor', { bitA: false, bitB: false }, 'OUT = 0');
    checkCase('half-adder', { bitA: true, bitB: true }, 'SUM = 0, CARRY = 1');
    checkCase('half-adder', { bitA: true, bitB: false }, 'SUM = 1, CARRY = 0');
    checkCase('half-adder', { bitA: false, bitB: false }, 'SUM = 0, CARRY = 0');
    checkCase('full-adder', { bitA: true, bitB: true, carryIn: true }, 'SUM = 1, COUT = 1');
    checkCase('full-adder', { bitA: false, bitB: false, carryIn: false }, 'SUM = 0, COUT = 0');
    checkCase('adder8', { byteA: 200, byteB: 100 }, 'S = 44 (0x2C), COUT = 1, Sum = 300');
    checkCase('adder8', { byteA: 10, byteB: 15 }, 'S = 25 (0x19), COUT = 0, Sum = 25');
  });

  it('builds 8-bit Register playground stimulus and validates inputs cleanly', () => {
    const regActive = buildPlaygroundInstance('register8', {
      ...DEFAULT_INPUTS,
      byteA: 0xa5,
      writeEnable: true,
      readEnable: true,
    });
    const outReg = stepGrid(regActive.initialGrid, regActive.targetTicks);
    expect(regActive.summarizeOutputs(outReg)).toBe('OUT = 165 (0xA5)');

    const regIdle = buildPlaygroundInstance('register8', {
      ...DEFAULT_INPUTS,
      byteA: 0,
      writeEnable: false,
      readEnable: false,
    });
    expect(regIdle.summarizeOutputs(regIdle.initialGrid)).toBe('OUT = 0 (0x00)');

    expect(parsePlaygroundByte('0x2A', 'Operand A')).toEqual({ ok: true, value: 42 });
    expect(parsePlaygroundByte('300', 'Operand A').ok).toBe(false);

    expect(() =>
      buildPlaygroundInstance('unknown' as never, DEFAULT_INPUTS),
    ).toThrow(/Unknown playground component/);
    expect(() =>
      buildPlaygroundInstance('adder8', { ...DEFAULT_INPUTS, byteA: 300 }),
    ).toThrow(RangeError);
  });
});
