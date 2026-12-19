import { describe, expect, it } from 'vitest';
import {
  type InstructionInput,
  VonNeumannCpu,
  decodeInstruction,
  encodeInstruction,
} from '../../src/components/index.ts';

function assembleFlat(instructions: readonly InstructionInput[]): number[] {
  const bytes: number[] = [];
  for (const inst of instructions) {
    const [op, arg] = encodeInstruction(inst);
    bytes.push(op, arg);
  }
  return bytes;
}

describe('components/cpu (Von Neumann Wireworld CPU)', () => {
  it('encodes, decodes, and validates Von Neumann instructions and floorplan regions', () => {
    const [opByte, argByte] = encodeInstruction({
      mnemonic: 'MOV_RM',
      destReg: 2,
      srcReg: 1,
      operand: 0x2a,
    });
    const decoded = decodeInstruction(opByte, argByte);
    expect(decoded).toEqual({
      mnemonic: 'MOV_RM',
      opcode: 2,
      destReg: 2,
      srcReg: 1,
      operand: 0x2a,
    });

    const [nopOp, nopArg] = encodeInstruction({ mnemonic: 'NOP' });
    expect(decodeInstruction(nopOp, nopArg)).toEqual({
      mnemonic: 'NOP',
      opcode: 0,
      destReg: 0,
      srcReg: 0,
      operand: 0,
    });

    expect(() => encodeInstruction({ mnemonic: 'INVALID' as never })).toThrow(/Invalid CPU mnemonic/);
    expect(() => encodeInstruction({ mnemonic: 'LOAD', destReg: 4, operand: 1 })).toThrow(RangeError);
    expect(() => encodeInstruction({ mnemonic: 'LOAD', destReg: 0, operand: 300 })).toThrow(RangeError);
    expect(() => decodeInstruction(-1, 0)).toThrow(RangeError);
    expect(() => decodeInstruction(0, 256)).toThrow(RangeError);

    const cpu = new VonNeumannCpu(64);
    expect(cpu.halted).toBe(false);
    expect(cpu.phase).toBe('IDLE');
    expect(cpu.cycleCount).toBe(0);
    expect(cpu.totalTicksExecuted).toBe(0);
    expect(Array.from(cpu.floorplan.regions.keys()).sort()).toEqual([
      'ALU',
      'BIU',
      'EU',
      'RAM',
      'REGISTERS',
    ]);
    expect(() => new VonNeumannCpu(0)).toThrow(RangeError);
    expect(() => cpu.run(0)).toThrow(RangeError);
  });

  it('executes a Fibonacci program via Fetch-Decode-Execute cycles in Wireworld CA', () => {
    const cpu = new VonNeumannCpu(64);

    // Program computing Fibonacci step-by-step in R0/R1 with loop counter in R2 and step 1 in R3:
    // Start at address 0:
    //  0: LOAD R0, 0       (F(0) = 0)
    //  2: LOAD R1, 1       (F(1) = 1)
    //  4: LOAD R2, 4       (4 loop iterations -> R0 = F(4) = 3, R1 = F(5) = 5)
    //  6: LOAD R3, 1       (decrement constant)
    // loop (addr 8):
    //  8: MOV [40], R1     (tmp = b)
    // 10: ADD R1, R0       (b = b + a)
    // 12: MOV R0, [40]     (a = tmp)
    // 14: SUB R2, R3       (counter -= 1; sets Z when R2 === 0)
    // 16: JZ 20            (if counter === 0 jump to done at 20)
    // 18: JMP 8            (loop)
    // done (addr 20):
    // 20: MOV [42], R0     (store F(4) = 3 to RAM[42])
    // 22: HLT
    const program = assembleFlat([
      { mnemonic: 'LOAD', destReg: 0, operand: 0 },
      { mnemonic: 'LOAD', destReg: 1, operand: 1 },
      { mnemonic: 'LOAD', destReg: 2, operand: 4 },
      { mnemonic: 'LOAD', destReg: 3, operand: 1 },
      { mnemonic: 'MOV_MR', srcReg: 1, operand: 40 },
      { mnemonic: 'ADD', destReg: 1, srcReg: 0 },
      { mnemonic: 'MOV_RM', destReg: 0, operand: 40 },
      { mnemonic: 'SUB', destReg: 2, srcReg: 3 },
      { mnemonic: 'JZ', operand: 20 },
      { mnemonic: 'JMP', operand: 8 },
      { mnemonic: 'MOV_MR', srcReg: 0, operand: 42 },
      { mnemonic: 'HLT' },
    ]);

    cpu.loadProgram(program, 0);
    const stepOne = cpu.stepInstruction();
    expect(stepOne.executed).toBe(true);
    expect(stepOne.phases).toEqual(['FETCH', 'DECODE', 'EXECUTE']);
    expect(stepOne.instruction?.mnemonic).toBe('LOAD');

    const runResult = cpu.run(100);
    expect(runResult.halted).toBe(true);
    expect(runResult.snapshot.registers).toEqual([3, 5, 0, 1]);
    expect(cpu.ram.peek(42)).toBe(3);
    expect(cpu.ram.peek(40)).toBe(3);
    expect(runResult.snapshot.phase).toBe('HALTED');
    expect(runResult.snapshot.busTransfer.direction).toBe('READ');

    // Stepping after HLT is a clean no-op
    const postHalt = cpu.stepInstruction();
    expect(postHalt.executed).toBe(false);
    expect(postHalt.phases).toEqual(['HALTED']);
    expect(postHalt.ticksExecuted).toBe(0);
  }, 15_000);

  it('executes NOP, MOV_RR, MUL, DIV, AND, OR, XOR, NOT and divide-by-zero trap', () => {
    const cpu = new VonNeumannCpu(64);
    const program = assembleFlat([
      { mnemonic: 'NOP' },
      { mnemonic: 'LOAD', destReg: 0, operand: 6 },
      { mnemonic: 'LOAD', destReg: 1, operand: 7 },
      { mnemonic: 'MUL', destReg: 0, srcReg: 1 }, // R0 = 42
      { mnemonic: 'MOV_RR', destReg: 2, srcReg: 0 }, // R2 = 42
      { mnemonic: 'LOAD', destReg: 3, operand: 5 }, // R3 = 5
      { mnemonic: 'DIV', destReg: 2, srcReg: 3 }, // R2 = 8
      { mnemonic: 'AND', destReg: 0, srcReg: 1 }, // 42 & 7 = 2
      { mnemonic: 'OR', destReg: 0, srcReg: 3 }, // 2 | 5 = 7
      { mnemonic: 'XOR', destReg: 0, srcReg: 1 }, // 7 ^ 7 = 0
      { mnemonic: 'NOT', destReg: 0 }, // ~0 = 255
      { mnemonic: 'HLT' },
    ]);

    cpu.loadProgram(program);
    const budgetRun = cpu.run(3);
    expect(budgetRun.halted).toBe(false);
    expect(budgetRun.cyclesExecuted).toBe(3);

    const restRun = cpu.run();
    expect(restRun.halted).toBe(true);
    expect(restRun.snapshot.registers[0]).toBe(255);
    expect(restRun.snapshot.registers[2]).toBe(8);
    expect(restRun.snapshot.ac).toBe(255);

    // Divide-by-zero trap test starting at custom address 4
    const trapProgram = assembleFlat([
      { mnemonic: 'LOAD', destReg: 0, operand: 99 },
      { mnemonic: 'LOAD', destReg: 1, operand: 0 },
      { mnemonic: 'DIV', destReg: 0, srcReg: 1 },
      { mnemonic: 'LOAD', destReg: 0, operand: 1 }, // should never execute
    ]);
    cpu.loadProgram(trapProgram, 4);
    const trapRes = cpu.run(10);
    expect(trapRes.halted).toBe(true);
    expect(trapRes.cyclesExecuted).toBe(3);
    expect(trapRes.snapshot.flags.divideByZero).toBe(true);
    expect(trapRes.snapshot.registers[0]).toBe(99);
  }, 15_000);
});
