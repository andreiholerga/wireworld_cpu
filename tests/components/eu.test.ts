import { describe, expect, it } from 'vitest';
import {
  type AluOpcode,
  ExecutionUnit,
  type LogicOpcode,
  assertRegisterIndex,
  assertValidAluOpcode,
  createAluCircuitBundle,
  createLogicUnit8,
} from '../../src/components/eu.ts';
import { readByteProbes } from '../../src/components/adders.ts';
import { collectByteInputNames, runCircuitOnce } from '../../src/components/alu.ts';
import { stepGrid } from '../../src/core/index.ts';

describe('components/eu (ALU & Execution Unit)', () => {
  it('computes 8-bit AND, OR, XOR, and NOT bitwise operations inside Wireworld CA', () => {
    const a = 0b1100_1010; // 202
    const b = 0b1010_0110; // 166

    const and8 = createLogicUnit8('AND');
    const or8 = createLogicUnit8('OR');
    const xor8 = createLogicUnit8('XOR');
    const not8 = createLogicUnit8('NOT');

    const abInputs: string[] = [];
    collectByteInputNames('A', a, abInputs);
    collectByteInputNames('B', b, abInputs);

    const andRun = runCircuitOnce(and8, abInputs, stepGrid);
    expect(readByteProbes(andRun.grid, andRun.shiftedProbes, 'OUT')).toBe(a & b);

    const orRun = runCircuitOnce(or8, abInputs, stepGrid);
    expect(readByteProbes(orRun.grid, orRun.shiftedProbes, 'OUT')).toBe(a | b);

    const xorRun = runCircuitOnce(xor8, abInputs, stepGrid);
    expect(readByteProbes(xorRun.grid, xorRun.shiftedProbes, 'OUT')).toBe(a ^ b);

    const notInputs = ['CLK'];
    collectByteInputNames('A', a, notInputs);
    const notRun = runCircuitOnce(not8, notInputs, stepGrid);
    expect(readByteProbes(notRun.grid, notRun.shiftedProbes, 'OUT')).toBe((~a) & 0xff);

    expect(() => createLogicUnit8('NAND' as LogicOpcode)).toThrow(/Invalid logic opcode/);
  });

  it('validates opcodes and register indices', () => {
    expect(assertValidAluOpcode('ADD')).toBe('ADD');
    expect(() => assertValidAluOpcode('NOP')).toThrow(/Invalid ALU opcode/);

    expect(assertRegisterIndex(0)).toBe(0);
    expect(assertRegisterIndex(3)).toBe(3);
    expect(() => assertRegisterIndex(-1)).toThrow(RangeError);
    expect(() => assertRegisterIndex(4)).toThrow(RangeError);
    expect(() => assertRegisterIndex(1.5)).toThrow(RangeError);
  });

  it('executes +, -, *, /, logic ops, and status flags (Z, C, N, V, DZ) in ExecutionUnit', { timeout: 15000 }, () => {
    const bundle = createAluCircuitBundle();
    const eu = new ExecutionUnit(bundle);

    expect(eu.accumulator).toBe(0);
    expect(eu.totalTicksExecuted).toBe(0);
    expect(eu.circuitBundle).toBe(bundle);
    expect(eu.lastCircuitGrid.equals(bundle.zeroDetector8.grid)).toBe(true);
    expect(eu.flags).toEqual({
      zero: true,
      carry: false,
      negative: false,
      overflow: false,
      divideByZero: false,
    });

    // ADD with signed overflow (120 + 20 = 140 -> N=1, V=1, C=0, Z=0)
    const addOverflow = eu.execute('ADD', 120, 20);
    expect(addOverflow.result).toBe(140);
    expect(addOverflow.flags).toEqual({
      zero: false,
      carry: false,
      negative: true,
      overflow: true,
      divideByZero: false,
    });
    expect(eu.accumulator).toBe(140);

    // ADD with unsigned carry & zero result (200 + 56 = 256 -> 0, C=1, Z=1)
    const addCarry = eu.execute('ADD', 200, 56);
    expect(addCarry.result).toBe(0);
    expect(addCarry.flags).toEqual({
      zero: true,
      carry: true,
      negative: false,
      overflow: false,
      divideByZero: false,
    });

    // SUB with negative borrow & signed overflow ((-128) - 1 = 127 -> 128 - 1 = 127, V=1, C=1)
    const subRes = eu.execute('SUB', 128, 1);
    expect(subRes.result).toBe(127);
    expect(subRes.flags.overflow).toBe(true);
    expect(subRes.flags.carry).toBe(true);

    // SUB producing negative unsigned borrow (3 - 10 = 249, C=0, N=1)
    const subNeg = eu.execute('SUB', 3, 10);
    expect(subNeg.result).toBe(249);
    expect(subNeg.flags.carry).toBe(false);
    expect(subNeg.flags.negative).toBe(true);

    // MUL with overflow (20 * 20 = 400 -> result=144, highByte=1, C=1, V=1)
    const mulRes = eu.execute('MUL', 20, 20);
    expect(mulRes.result).toBe(144);
    expect(mulRes.highByte).toBe(1);
    expect(mulRes.flags.carry).toBe(true);
    expect(mulRes.flags.overflow).toBe(true);

    // DIV normal & DIV by zero
    const divRes = eu.execute('DIV', 100, 9);
    expect(divRes.result).toBe(11);
    expect(divRes.remainder).toBe(1);
    expect(divRes.flags.divideByZero).toBe(false);

    const divZero = eu.execute('DIV', 50, 0);
    expect(divZero.result).toBe(0);
    expect(divZero.flags.divideByZero).toBe(true);
    expect(divZero.flags.zero).toBe(true);

    // Bitwise AND, OR, XOR, NOT
    expect(eu.execute('AND', 0xf0, 0x3c).result).toBe(0x30);
    expect(eu.execute('OR', 0xf0, 0x0f).result).toBe(0xff);
    expect(eu.execute('XOR', 0xaa, 0xff).result).toBe(0x55);
    expect(eu.execute('NOT', 0x55).result).toBe(0xaa);

    expect(eu.totalTicksExecuted).toBeGreaterThan(0);
    expect(() => eu.execute('JMP' as AluOpcode, 0, 0)).toThrow(/Invalid ALU opcode/);
    expect(() => eu.execute('ADD', 256, 0)).toThrow(RangeError);
  });

  it('executes register-to-register EU instructions and supports state reset', { timeout: 15000 }, () => {
    const eu = new ExecutionUnit();
    eu.setAccumulator(99);
    expect(eu.accumulator).toBe(99);
    expect(() => eu.setAccumulator(256)).toThrow(RangeError);

    eu.setRegister(0, 15);
    eu.setRegister(1, 27);
    eu.setRegister(2, 0);
    expect(eu.getRegister(0)).toBe(15);
    expect(eu.getRegistersSnapshot()).toEqual([15, 27, 0, 0]);

    const addReg = eu.executeRegisterOp('ADD', 0, 1);
    expect(addReg.result).toBe(42);
    expect(eu.getRegister(0)).toBe(42);

    // Divide-by-zero leaves destination register unmodified while latching DZ flag
    const divTrap = eu.executeRegisterOp('DIV', 0, 2);
    expect(divTrap.flags.divideByZero).toBe(true);
    expect(eu.getRegister(0)).toBe(42);
    expect(eu.flags.divideByZero).toBe(true);

    eu.reset();
    expect(eu.accumulator).toBe(0);
    expect(eu.getRegistersSnapshot()).toEqual([0, 0, 0, 0]);
    expect(eu.totalTicksExecuted).toBe(0);
    expect(eu.flags.zero).toBe(true);
    expect(eu.flags.divideByZero).toBe(false);
  });
});
