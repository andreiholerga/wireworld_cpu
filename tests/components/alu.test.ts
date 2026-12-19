import { describe, expect, it } from 'vitest';
import {
  createMultiplierStage8,
  createZeroDetector8,
  divide8WithWireworld,
  isZeroWithWireworld,
  multiply8WithWireworld,
} from '../../src/components/alu.ts';
import { createRippleCarryAdder8, createSubtractor8 } from '../../src/components/adders.ts';
import { stepGrid } from '../../src/core/index.ts';

describe('components/alu (multiplier & divider)', () => {
  it('detects zero vs non-zero bytes genuinely inside Wireworld ZeroDetector8', () => {
    const zeroDetector = createZeroDetector8();

    expect(isZeroWithWireworld(0, stepGrid, zeroDetector).zero).toBe(true);
    expect(isZeroWithWireworld(1, stepGrid, zeroDetector).zero).toBe(false);
    expect(isZeroWithWireworld(128, stepGrid, zeroDetector).zero).toBe(false);
    expect(isZeroWithWireworld(255, stepGrid, zeroDetector).zero).toBe(false);
    expect(() => isZeroWithWireworld(-1, stepGrid, zeroDetector)).toThrow(RangeError);
    expect(() => isZeroWithWireworld(256, stepGrid, zeroDetector)).toThrow(RangeError);
  });

  it('computes 8-bit multiplication and overflow flags inside Wireworld CA', { timeout: 15000 }, () => {
    const circuits = {
      multiplierStage: createMultiplierStage8(),
      adder8: createRippleCarryAdder8(),
      zeroDetector8: createZeroDetector8(),
    };

    const cases: readonly [number, number][] = [
      [0, 0],
      [13, 17],
      [16, 16],
      [255, 255],
    ];

    for (const [a, b] of cases) {
      const res = multiply8WithWireworld(a, b, stepGrid, circuits);
      const expected16 = a * b;
      expect(res.product16).toBe(expected16);
      expect(res.product).toBe(expected16 & 0xff);
      expect(res.overflow).toBe(expected16 > 255);
      expect(res.carry).toBe(expected16 > 255);
      expect(res.zero).toBe((expected16 & 0xff) === 0);
      expect(res.ticksExecuted).toBeGreaterThan(0);
    }

    // Also verify default circuit creation path and operand validation
    expect(multiply8WithWireworld(6, 7, stepGrid).product).toBe(42);
    expect(() => multiply8WithWireworld(-1, 5, stepGrid, circuits)).toThrow(RangeError);
    expect(() => multiply8WithWireworld(5, 300, stepGrid, circuits)).toThrow(RangeError);
  });

  it('computes 8-bit unsigned division and divide-by-zero flag inside Wireworld CA', { timeout: 15000 }, () => {
    const circuits = {
      zeroDetector8: createZeroDetector8(),
      subtractor8: createSubtractor8(),
    };

    const divZero = divide8WithWireworld(42, 0, stepGrid, circuits);
    expect(divZero.divideByZero).toBe(true);
    expect(divZero.quotient).toBe(0);
    expect(divZero.remainder).toBe(0);
    expect(divZero.zero).toBe(true);

    const cases: readonly [number, number][] = [
      [0, 5],
      [42, 7],
      [100, 9],
      [255, 130],
    ];

    for (const [dividend, divisor] of cases) {
      const res = divide8WithWireworld(dividend, divisor, stepGrid, circuits);
      const expectedQ = Math.floor(dividend / divisor);
      const expectedR = dividend % divisor;
      expect(res.divideByZero).toBe(false);
      expect(res.quotient).toBe(expectedQ);
      expect(res.remainder).toBe(expectedR);
      expect(res.zero).toBe(expectedQ === 0);
      expect(res.ticksExecuted).toBeGreaterThan(0);
    }

    // Also verify default circuit creation path and operand validation
    expect(divide8WithWireworld(15, 3, stepGrid).quotient).toBe(5);
    expect(() => divide8WithWireworld(256, 2, stepGrid, circuits)).toThrow(RangeError);
    expect(() => divide8WithWireworld(10, -2, stepGrid, circuits)).toThrow(RangeError);
  });
});
