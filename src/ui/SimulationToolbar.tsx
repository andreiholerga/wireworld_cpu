import { type ChangeEvent, type CSSProperties } from 'react';
import type { CpuPhase } from '../components/index.ts';

/**
 * Props for the Wireworld CPU & Cellular Automaton {@link SimulationToolbar}.
 */
export interface SimulationToolbarProps {
  /** Whether continuous CA playback is currently running. */
  readonly isPlaying: boolean;
  /** Whether the Von Neumann CPU has reached `HLT` or a divide-by-zero trap. */
  readonly isHalted: boolean;
  /** Current CA tick count rendered in the status strip. */
  readonly tick: number;
  /** Current completed Fetch–Decode–Execute cycle count. */
  readonly cycleCount: number;
  /** Current Von Neumann CPU phase (`IDLE | FETCH | DECODE | EXECUTE | HALTED`). */
  readonly phase: CpuPhase;
  /** Current Program Counter (`PC`) byte address. */
  readonly pc: number;
  /** Playback rate in ticks per second (`1..30` Hz). */
  readonly speedHz: number;
  /** Toggles continuous CA playback. */
  readonly onTogglePlay: () => void;
  /** Advances the Wireworld cellular automaton by one generation tick. */
  readonly onStepTick: () => void;
  /** Executes one complete Von Neumann CPU Fetch–Decode–Execute instruction cycle. */
  readonly onStepInstruction: () => void;
  /** Updates playback speed in ticks per second (`1..30` Hz). */
  readonly onSpeedChange: (speedHz: number) => void;
  /** Resets both CPU state and CA grid. */
  readonly onReset: () => void;
}

const toolbarStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
  padding: '10px 14px',
  backgroundColor: '#111827',
  border: '1px solid #1f2937',
  borderRadius: '10px',
  color: '#e5e7eb',
};

const groupStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '8px',
};

const buttonBaseStyle: CSSProperties = {
  backgroundColor: '#1e293b',
  color: '#f8fafc',
  border: '1px solid #334155',
  borderRadius: '7px',
  padding: '6px 12px',
  fontSize: '13px',
  fontWeight: 600,
  cursor: 'pointer',
};

const pillStyle: CSSProperties = {
  backgroundColor: '#0f172a',
  border: '1px solid #1e293b',
  borderRadius: '6px',
  padding: '4px 9px',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: '12px',
  color: '#cbd5e1',
};

/**
 * Interactive simulation control bar providing Play/Pause, Step Tick, Step Instruction,
 * playback Speed slider (`1–30 Hz`), Reset, and live CPU/CA status badges.
 */
export function SimulationToolbar({
  isPlaying,
  isHalted,
  tick,
  cycleCount,
  phase,
  pc,
  speedHz,
  onTogglePlay,
  onStepTick,
  onStepInstruction,
  onSpeedChange,
  onReset,
}: SimulationToolbarProps) {
  const handleSpeedInput = (event: ChangeEvent<HTMLInputElement>): void => {
    const next = Number.parseInt(event.target.value, 10);
    if (!Number.isNaN(next)) {
      onSpeedChange(Math.max(1, Math.min(30, next)));
    }
  };

  return (
    <section aria-label="Simulation controls" style={toolbarStyle}>
      <div style={groupStyle}>
        <button
          type="button"
          onClick={onTogglePlay}
          style={{
            ...buttonBaseStyle,
            backgroundColor: isPlaying ? '#0369a1' : '#0f766e',
            borderColor: isPlaying ? '#38bdf8' : '#14b8a6',
          }}
        >
          {isPlaying ? 'Pause' : 'Play'}
        </button>

        <button
          type="button"
          onClick={onStepTick}
          disabled={isPlaying}
          title="Advance Wireworld CA by 1 tick"
          style={{
            ...buttonBaseStyle,
            opacity: isPlaying ? 0.55 : 1,
            cursor: isPlaying ? 'not-allowed' : 'pointer',
          }}
        >
          Step Tick
        </button>

        <button
          type="button"
          onClick={onStepInstruction}
          disabled={isHalted}
          title="Execute 1 Fetch-Decode-Execute CPU instruction"
          style={{
            ...buttonBaseStyle,
            backgroundColor: '#1d4ed8',
            borderColor: '#3b82f6',
            opacity: isHalted ? 0.5 : 1,
            cursor: isHalted ? 'not-allowed' : 'pointer',
          }}
        >
          Step Instruction
        </button>

        <button type="button" onClick={onReset} title="Reset CPU and Wireworld CA" style={buttonBaseStyle}>
          Reset
        </button>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginLeft: '6px',
            fontSize: '12px',
            color: '#cbd5e1',
          }}
        >
          <span>Speed</span>
          <input
            type="range"
            min={1}
            max={30}
            step={1}
            value={speedHz}
            onChange={handleSpeedInput}
            aria-label="Playback speed"
            style={{ accentColor: '#38bdf8', cursor: 'pointer' }}
          />
          <span
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              minWidth: '42px',
              color: '#7dd3fc',
            }}
          >
            {speedHz} Hz
          </span>
        </label>
      </div>

      <div style={groupStyle}>
        <span style={pillStyle}>Tick: {tick}</span>
        <span style={pillStyle}>Cycle: {cycleCount}</span>
        <span style={pillStyle}>PC: 0x{pc.toString(16).padStart(2, '0').toUpperCase()}</span>
        <span
          style={{
            ...pillStyle,
            color: isHalted ? '#f87171' : '#38bdf8',
            borderColor: isHalted ? '#7f1d1d' : '#0369a1',
          }}
        >
          {phase}
        </span>
      </div>
    </section>
  );
}
