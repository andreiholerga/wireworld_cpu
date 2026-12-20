import { describe, expect, it } from 'vitest';
import { VonNeumannCpu } from '../../src/components/index.ts';
import {
  AssemblerError,
  BUILTIN_PROGRAMS,
  assemble,
  loadAssembledProgram,
} from '../../src/services/index.ts';

describe('services/assembler', () => {
  it('assembles two-pass labels, comments, hex/binary literals, LOAD/MOV variants, and all ALU ops', () => {
    const src = `
      ; Full opcode coverage test
      start: LOAD R0, 0x0A # hex 10 ; inline semicolon after hash
      MOV R1, 0b00000101   ; binary 5 treated as LOAD
      MOV R2, R0
      MOV [0x20], R1
      MOV R3, [32]
      ADD R0, R1
      SUB R0, R1
      MUL R0, R1
      DIV R0, R3
      AND R0, R1
      OR R0, R3
      XOR R0, R1
      NOT R0
      NOP
      JZ end
      JMP start
      end: HLT
    `;

    const assembled = assemble(src, { startAddress: 4, ramSize: 64 });
    expect(assembled.startAddress).toBe(4);
    expect(assembled.labels.get('start')).toBe(4);
    expect(assembled.labels.get('end')).toBe(4 + 16 * 2);
    expect(assembled.bytes.length).toBe(17 * 2);
    expect(assembled.lines[0]!.instruction).toMatchObject({
      mnemonic: 'LOAD',
      destReg: 0,
      operand: 10,
    });
    expect(assembled.lines[1]!.instruction).toMatchObject({
      mnemonic: 'LOAD',
      destReg: 1,
      operand: 5,
    });
    expect(assembled.lines[2]!.instruction).toMatchObject({
      mnemonic: 'MOV_RR',
      destReg: 2,
      srcReg: 0,
    });
    expect(assembled.lines[3]!.instruction).toMatchObject({
      mnemonic: 'MOV_MR',
      srcReg: 1,
      operand: 32,
    });
    expect(assembled.lines[4]!.instruction).toMatchObject({
      mnemonic: 'MOV_RM',
      destReg: 3,
      operand: 32,
    });
  });

  it('provides verified BUILTIN_PROGRAMS and loads them into VonNeumannCpu via loadAssembledProgram', () => {
    expect(BUILTIN_PROGRAMS.map((p) => p.id)).toEqual([
      'add-store',
      'mul-div',
      'fibonacci',
    ]);

    const cpu = new VonNeumannCpu(64);
    const addProg = BUILTIN_PROGRAMS[0]!;
    const { assembled, loadTicks } = loadAssembledProgram(cpu, addProg.source);
    expect(loadTicks).toBeGreaterThan(0);
    expect(assembled.lines.length).toBe(5);

    const runRes = cpu.run(20);
    expect(runRes.halted).toBe(true);
    expect(cpu.ram.peek(32)).toBe(42);

    // Pre-assembled object overload
    const preAssembled = assemble('LOAD R0, 7\nHLT', { ramSize: 64 });
    loadAssembledProgram(cpu, preAssembled, 2);
    expect(cpu.pc.lastValue).toBe(2);
    expect(cpu.run(5).snapshot.registers[0]).toBe(7);
  }, 15_000);

  it('reports line-specific AssemblerError diagnostics for malformed assembly and bounds errors', () => {
    const expectAsmError = (src: string, pattern: RegExp, expectedLine?: number, opts = {}) => {
      let caught: unknown;
      try {
        assemble(src, opts);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AssemblerError);
      const asmErr = caught as AssemblerError;
      expect(asmErr.message).toMatch(pattern);
      if (expectedLine !== undefined) {
        expect(asmErr.line).toBe(expectedLine);
      }
    };

    expectAsmError('; only comments\n  # blank\n', /no instructions/i, 0);
    expectAsmError('LOAD R0, 1', /RAM size must be/i, 0, { ramSize: 1 });
    expectAsmError('LOAD R0, 1', /RAM size must be/i, 0, { ramSize: 300 });
    expectAsmError('LOAD R0, 1', /Start address/i, 0, { startAddress: 16, ramSize: 16 });
    expectAsmError('1badlabel:\nHLT', /Invalid label name/i, 1);
    expectAsmError('R0:\nHLT', /Invalid label name/i, 1);
    expectAsmError('loop:\nNOP\nloop:\nHLT', /Duplicate label/i, 3);
    expectAsmError('LOAD R0, 1\nHLT', /exceeds 2-byte RAM/i, 2, { ramSize: 2 });
    expectAsmError('ADD R0, ', /empty operand/i, 1);
    expectAsmError('FOOBAR R0, R1', /Unknown instruction mnemonic/i, 1);
    expectAsmError('HLT 1', /expects 0 operand/i, 1);
    expectAsmError('NOT R0, R1', /expects 1 operand/i, 1);
    expectAsmError('LOAD R4, 1', /Expected register R0..R3/i, 1);
    expectAsmError('LOAD R0, xyz', /Invalid numeric literal/i, 1);
    expectAsmError('LOAD R0, 256', /out of range/i, 1);
    expectAsmError('LOAD R0, -1', /out of range/i, 1);
    expectAsmError('JMP R1', /cannot be used as an address/i, 1);
    expectAsmError('JMP missing_label', /Undefined label/i, 1);
    expectAsmError('MOV [10], [20]', /Memory-to-memory MOV is not supported/i, 1);
    expectAsmError('MOV R0, [32]', /out of range/i, 1, { ramSize: 16 });
    expectAsmError('JMP tail\ntail:', /resolves to address 2, outside \[0, 1\]/i, 1, { ramSize: 2 });

    // CRLF line endings and tab separators assemble cleanly
    const crlfProg = assemble('\tLOAD\tR0,\t0x2A\r\n\tHLT\r\n');
    expect(Array.from(crlfProg.bytes)).toEqual([0x10, 0x2a, 0xf0, 0x00]);
  });
});
