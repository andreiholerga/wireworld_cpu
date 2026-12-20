import { describe, expect, it } from 'vitest';
import { Grid } from '../../src/core/index.ts';
import {
  SimulatorService,
  classifyAssemblerError,
  formatValidationIssue,
  parseByteInput,
  parseRamAddressInput,
  validateAssemblySource,
  validateStepCount,
} from '../../src/services/index.ts';

describe('services/validation and services/simulatorService', () => {
  it('validates bytes, RAM addresses, step counts, and classifies assembly/runtime errors cleanly', () => {
    expect(parseByteInput(42)).toEqual({ ok: true, value: 42 });
    expect(parseByteInput('0xFF')).toEqual({ ok: true, value: 255 });
    expect(parseByteInput('0b1010')).toEqual({ ok: true, value: 10 });
    expect(parseByteInput('256', 'TestByte')).toEqual({
      ok: false,
      issue: {
        code: 'INVALID_BYTE',
        message: 'TestByte must be an integer in [0, 255] (got "256").',
      },
    });
    expect(parseByteInput(1.5).ok).toBe(false);
    expect(parseByteInput('abc').ok).toBe(false);

    expect(parseRamAddressInput(15, 16)).toEqual({ ok: true, value: 15 });
    expect(parseRamAddressInput('0x0a', 16)).toEqual({ ok: true, value: 10 });
    expect(parseRamAddressInput('0b111', 16)).toEqual({ ok: true, value: 7 });
    expect(parseRamAddressInput(16, 16).ok).toBe(false);
    expect(parseRamAddressInput('bad', 16).ok).toBe(false);
    expect(parseRamAddressInput(0, 0).ok).toBe(false);
    expect(parseRamAddressInput(0, 300).ok).toBe(false);

    expect(validateStepCount(10)).toEqual({ ok: true, value: 10 });
    expect(validateStepCount(0).ok).toBe(false);
    expect(validateStepCount(10_001).ok).toBe(false);
    expect(validateStepCount(2.5).ok).toBe(false);

    expect(validateAssemblySource('')).toMatchObject({
      ok: false,
      issue: { code: 'EMPTY_ASM' },
    });
    expect(validateAssemblySource('BADOP R0, R1')).toMatchObject({
      ok: false,
      issue: { code: 'INVALID_OPCODE', line: 1 },
    });
    expect(validateAssemblySource('MOV R0, [99]', 16)).toMatchObject({
      ok: false,
      issue: { code: 'OUT_OF_BOUNDS_RAM', line: 1 },
    });
    expect(validateAssemblySource('LOAD R0, 1', 16, 99)).toMatchObject({
      ok: false,
      issue: { code: 'OUT_OF_BOUNDS_RAM' },
    });
    expect(validateAssemblySource('ADD R0, R9')).toMatchObject({
      ok: false,
      issue: { code: 'MALFORMED_ASM', line: 1 },
    });

    expect(classifyAssemblerError(new Error('boom'))).toEqual({
      code: 'RUNTIME_ERROR',
      message: 'boom',
    });
    expect(classifyAssemblerError('plain string error')).toEqual({
      code: 'RUNTIME_ERROR',
      message: 'plain string error',
    });
    expect(
      formatValidationIssue({ code: 'DIVIDE_BY_ZERO', message: 'cannot divide by 0' }),
    ).toBe('[DIVIDE_BY_ZERO] cannot divide by 0');
  });

  it('executes Add & Store and Multiply & Divide presets end-to-end inside SimulatorService', () => {
    const svc = new SimulatorService(64);
    expect(svc.getSnapshot().caRegions.has('ALU')).toBe(true);

    // Preset 1: add-store (19 + 23 = 42 -> RAM[32])
    const loadAdd = svc.loadPreset('add-store');
    expect(loadAdd.ok).toBe(true);
    expect(loadAdd.snapshot.assembled?.lines.length).toBe(5);

    const step1 = svc.stepInstruction();
    expect(step1.ok).toBe(true);
    expect(step1.snapshot.cpu.registers[0]).toBe(19);
    expect(step1.snapshot.caTick).toBe(8);

    const finishAdd = svc.runProgram(20);
    expect(finishAdd.ok).toBe(true);
    expect(finishAdd.snapshot.isHalted).toBe(true);
    expect(finishAdd.snapshot.ram[32]).toBe(42);

    // Stepping when halted returns ok without advancing caTick
    const haltedTick = svc.getSnapshot().caTick;
    const afterHalt = svc.stepInstruction();
    expect(afterHalt.ok).toBe(true);
    expect(afterHalt.snapshot.caTick).toBe(haltedTick);

    // Preset 2: mul-div (6 * 7 = 42 -> RAM[32], 42 / 5 = 8 -> RAM[33])
    const loadMulDiv = svc.loadPreset('mul-div');
    expect(loadMulDiv.ok).toBe(true);
    const finishMulDiv = svc.runProgram(30);
    expect(finishMulDiv.ok).toBe(true);
    expect(finishMulDiv.snapshot.ram[32]).toBe(42);
    expect(finishMulDiv.snapshot.ram[33]).toBe(8);
  }, 15_000);

  it('executes full Fibonacci preset integration inside SimulatorService', () => {
    const svc = new SimulatorService(64);
    const loaded = svc.loadPreset('fibonacci');
    expect(loaded.ok).toBe(true);

    const res = svc.runProgram(100);
    expect(res.ok).toBe(true);
    expect(res.snapshot.isHalted).toBe(true);
    expect(res.snapshot.cpu.registers).toEqual([3, 5, 0, 1]);
    expect(res.snapshot.ram[42]).toBe(3);
  }, 15_000);

  it('handles invalid ASM, divide-by-zero traps, RAM patching, CA stepping, and canvas switching cleanly', () => {
    const svc = new SimulatorService(64);

    // Unknown preset & malformed ASM leave system un-crashed with lastIssue set
    const badPreset = svc.loadPreset('does-not-exist');
    expect(badPreset.ok).toBe(false);
    expect(badPreset.issue?.code).toBe('RUNTIME_ERROR');

    const badAsm = svc.assembleAndLoad('JMP noway');
    expect(badAsm.ok).toBe(false);
    expect(badAsm.issue?.code).toBe('MALFORMED_ASM');
    expect(badAsm.snapshot.lastIssue?.line).toBe(1);

    // Invalid step & run budgets
    expect(svc.stepCaTicks(0).ok).toBe(false);
    expect(svc.stepCaTicks(5).snapshot.caTick).toBe(5);
    expect(svc.runProgram(0).issue?.code).toBe('INVALID_STEP_COUNT');

    // RAM patch & read validation (including empty string / whitespace literals)
    expect(svc.patchRamByte(99, 10).issue?.code).toBe('OUT_OF_BOUNDS_RAM');
    expect(svc.patchRamByte('   ', 10).issue?.code).toBe('OUT_OF_BOUNDS_RAM');
    expect(svc.patchRamByte(5, 300).issue?.code).toBe('INVALID_BYTE');
    expect(svc.patchRamByte(5, '').issue?.code).toBe('INVALID_BYTE');
    expect(svc.readRamByte(99).ok).toBe(false);

    expect(svc.patchRamByte('0x10', '0x7B').ok).toBe(true);
    expect(svc.readRamByte(16)).toEqual({ ok: true, value: 123 });

    // Divide-by-zero trap during stepInstruction and runProgram
    const trapAsm = 'LOAD R0, 25\nLOAD R1, 0\nDIV R0, R1\nHLT';
    expect(svc.assembleAndLoad(trapAsm).ok).toBe(true);
    expect(svc.stepInstruction().ok).toBe(true);
    expect(svc.stepInstruction().ok).toBe(true);
    const trapStep = svc.stepInstruction();
    expect(trapStep.ok).toBe(false);
    expect(trapStep.issue?.code).toBe('DIVIDE_BY_ZERO');
    expect(trapStep.snapshot.isHalted).toBe(true);

    expect(svc.assembleAndLoad(trapAsm).ok).toBe(true);
    const trapRun = svc.runProgram(10);
    expect(trapRun.ok).toBe(false);
    expect(trapRun.issue?.code).toBe('DIVIDE_BY_ZERO');

    // Canvas grid switching & reset
    const customGrid = new Grid(12, 12);
    svc.loadCircuitIntoCanvas(customGrid);
    expect(svc.getSnapshot().caGrid.width).toBe(12);
    expect(svc.getSnapshot().caRegions.size).toBe(0);

    svc.inspectFloorplan();
    expect(svc.getSnapshot().caRegions.has('RAM')).toBe(true);

    svc.reset();
    expect(svc.getSnapshot().assembled).toBeNull();
    expect(svc.getSnapshot().lastIssue).toBeNull();
    expect(svc.getSnapshot().lastStep).toBeNull();
  }, 15_000);
});
