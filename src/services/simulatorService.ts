import {
  type CpuSnapshot,
  type CpuStepResult,
  DEFAULT_RAM_SIZE,
  VonNeumannCpu,
} from '../components/index.ts';
import { type Grid, type ModuleRegion, WireworldSimulator } from '../core/index.ts';
import {
  type AssembledProgram,
  BUILTIN_PROGRAMS,
  loadAssembledProgram,
} from './assembler.ts';
import {
  type ValidationIssue,
  type ValidationResult,
  parseByteInput,
  parseRamAddressInput,
  validateAssemblySource,
  validateStepCount,
} from './validation.ts';

/**
 * Unified UI-facing state snapshot published by {@link SimulatorService}.
 */
export interface SimulatorServiceSnapshot {
  readonly cpu: CpuSnapshot;
  readonly ram: Uint8Array;
  readonly caGrid: Grid;
  readonly caTick: number;
  readonly caRegions: ReadonlyMap<string, ModuleRegion>;
  readonly assembled: AssembledProgram | null;
  readonly lastIssue: ValidationIssue | null;
  readonly lastStep: CpuStepResult | null;
  readonly isHalted: boolean;
}

/**
 * Action outcome returned by mutating {@link SimulatorService} commands.
 */
export interface ServiceActionResult {
  readonly ok: boolean;
  readonly issue: ValidationIssue | null;
  readonly snapshot: SimulatorServiceSnapshot;
}

/**
 * Stateful application service orchestrating {@link VonNeumannCpu}, two-pass program assembly,
 * live visual Wireworld CA floorplan simulation, and non-crashing input/runtime validation.
 */
export class SimulatorService {
  public readonly cpu: VonNeumannCpu;
  public readonly caSimulator: WireworldSimulator;
  private currentRegions: ReadonlyMap<string, ModuleRegion>;
  private assembledProgram: AssembledProgram | null = null;
  private currentIssue: ValidationIssue | null = null;
  private currentLastStep: CpuStepResult | null = null;

  /**
   * Initializes a simulator service backed by a fresh {@link VonNeumannCpu} and live CA floorplan.
   *
   * @param ramSize - Addressable RAM capacity in bytes (`1..256`, default `256`).
   */
  public constructor(ramSize: number = DEFAULT_RAM_SIZE) {
    this.cpu = new VonNeumannCpu(ramSize);
    this.caSimulator = new WireworldSimulator(this.cpu.floorplan.grid);
    this.currentRegions = this.cpu.floorplan.regions;
  }

  /**
   * Captures a consistent snapshot of CPU registers, RAM contents, active CA canvas grid,
   * assembled listing, and any current validation diagnostic.
   */
  public getSnapshot(): SimulatorServiceSnapshot {
    return {
      cpu: this.cpu.snapshot(),
      ram: this.cpu.ram.snapshot(),
      caGrid: this.caSimulator.snapshot(),
      caTick: this.caSimulator.tick,
      caRegions: this.currentRegions,
      assembled: this.assembledProgram,
      lastIssue: this.currentIssue,
      lastStep: this.currentLastStep,
      isHalted: this.cpu.halted,
    };
  }

  private buildResult(ok: boolean, issue: ValidationIssue | null): ServiceActionResult {
    this.currentIssue = issue;
    return {
      ok,
      issue,
      snapshot: this.getSnapshot(),
    };
  }

  /**
   * Assembles `source` and loads the compiled program into CPU RAM without crashing on errors.
   *
   * @param source - Multi-line assembly source text.
   * @param startAddress - Initial RAM load offset (default `0`).
   * @returns Outcome object containing `ok`, any {@link ValidationIssue}, and current snapshot.
   */
  public assembleAndLoad(source: string, startAddress = 0): ServiceActionResult {
    const validated = validateAssemblySource(source, this.cpu.ram.size, startAddress);
    if (!validated.ok) {
      return this.buildResult(false, validated.issue);
    }

    loadAssembledProgram(this.cpu, validated.value, startAddress);
    this.assembledProgram = validated.value;
    this.currentLastStep = null;
    this.caSimulator.reset(this.cpu.floorplan.grid);
    this.currentRegions = this.cpu.floorplan.regions;
    return this.buildResult(true, null);
  }

  /**
   * Loads and assembles one of {@link BUILTIN_PROGRAMS} by ID (`'add-store'`, `'mul-div'`, `'fibonacci'`).
   *
   * @param presetId - Identifier from {@link BUILTIN_PROGRAMS}.
   * @returns Outcome object indicating success or missing-preset diagnostic.
   */
  public loadPreset(presetId: string): ServiceActionResult {
    const preset = BUILTIN_PROGRAMS.find((item) => item.id === presetId);
    if (!preset) {
      return this.buildResult(false, {
        code: 'RUNTIME_ERROR',
        message: `Unknown preset program "${presetId}".`,
      });
    }
    return this.assembleAndLoad(preset.source, 0);
  }

  /**
   * Advances the visual Wireworld CA grid by `ticks` generations.
   *
   * @param ticks - Positive integer tick count (`1..10000`, default `1`).
   */
  public stepCaTicks(ticks = 1): ServiceActionResult {
    const valid = validateStepCount(ticks);
    if (!valid.ok) {
      return this.buildResult(false, valid.issue);
    }
    this.caSimulator.step(valid.value);
    return this.buildResult(true, null);
  }

  /**
   * Executes one full Fetch → Decode → Execute CPU cycle and advances the visual CA floorplan.
   * Reports a structured `'DIVIDE_BY_ZERO'` diagnostic when a `DIV` instruction divides by `0`.
   */
  public stepInstruction(): ServiceActionResult {
    const stepRes = this.cpu.stepInstruction();
    this.currentLastStep = stepRes;
    if (stepRes.executed) {
      this.caSimulator.step(8);
    }

    if (stepRes.snapshot.flags.divideByZero) {
      return this.buildResult(false, {
        code: 'DIVIDE_BY_ZERO',
        message: 'Divide-by-zero trap raised during DIV instruction; CPU halted.',
      });
    }

    return this.buildResult(true, null);
  }

  /**
   * Runs the loaded CPU program until `HLT`, divide-by-zero trap, or `maxCycles` is reached.
   *
   * @param maxCycles - Positive integer cycle budget (`1..10000`, default `250`).
   */
  public runProgram(maxCycles = 250): ServiceActionResult {
    const valid = validateStepCount(maxCycles);
    if (!valid.ok) {
      return this.buildResult(false, valid.issue);
    }

    const runRes = this.cpu.run(valid.value);
    this.caSimulator.step(Math.max(1, runRes.cyclesExecuted) * 8);

    if (runRes.snapshot.flags.divideByZero) {
      return this.buildResult(false, {
        code: 'DIVIDE_BY_ZERO',
        message: 'Divide-by-zero trap raised during program execution; CPU halted.',
      });
    }

    return this.buildResult(true, null);
  }

  /**
   * Safely validates and writes a byte into RAM at `addressInput`, returning a diagnostic on
   * out-of-range addresses or invalid byte values.
   *
   * @param addressInput - Candidate RAM address (number or decimal/`0x`/`0b` string).
   * @param valueInput - Candidate byte value (number or decimal/`0x`/`0b` string).
   */
  public patchRamByte(addressInput: string | number, valueInput: string | number): ServiceActionResult {
    const addrRes = parseRamAddressInput(addressInput, this.cpu.ram.size);
    if (!addrRes.ok) {
      return this.buildResult(false, addrRes.issue);
    }
    const byteRes = parseByteInput(valueInput, 'RAM byte');
    if (!byteRes.ok) {
      return this.buildResult(false, byteRes.issue);
    }

    this.cpu.ram.write(addrRes.value, byteRes.value);
    return this.buildResult(true, null);
  }

  /**
   * Safely validates and reads one byte from RAM at `addressInput`.
   *
   * @param addressInput - Candidate RAM address.
   */
  public readRamByte(addressInput: string | number): ValidationResult<number> {
    const addrRes = parseRamAddressInput(addressInput, this.cpu.ram.size);
    if (!addrRes.ok) {
      this.currentIssue = addrRes.issue;
      return addrRes;
    }
    this.currentIssue = null;
    return { ok: true, value: this.cpu.ram.read(addrRes.value).value };
  }

  /**
   * Loads an arbitrary {@link Grid} (such as an isolated gate or adder from Component Playground)
   * onto the visual Wireworld canvas simulator.
   *
   * @param grid - Target circuit grid.
   * @param regions - Optional zoomable subsystem regions (defaults to empty map).
   */
  public loadCircuitIntoCanvas(
    grid: Grid,
    regions: ReadonlyMap<string, ModuleRegion> = new Map(),
  ): ServiceActionResult {
    this.caSimulator.reset(grid);
    this.currentRegions = regions;
    return this.buildResult(true, null);
  }

  /**
   * Restores the visual Wireworld canvas simulator back to the full Von Neumann CPU floorplan.
   */
  public inspectFloorplan(): ServiceActionResult {
    return this.loadCircuitIntoCanvas(this.cpu.floorplan.grid, this.cpu.floorplan.regions);
  }

  /**
   * Resets CPU registers, RAM, diagnostic banner state, and the CA floorplan grid.
   */
  public reset(): ServiceActionResult {
    this.cpu.reset();
    this.assembledProgram = null;
    this.currentLastStep = null;
    this.caSimulator.reset(this.cpu.floorplan.grid);
    this.currentRegions = this.cpu.floorplan.regions;
    return this.buildResult(true, null);
  }
}
