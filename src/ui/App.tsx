import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SimulatorService,
  type SimulatorServiceSnapshot,
  formatValidationIssue,
  getAppMetadata,
} from '../services/index.ts';
import { CanvasGridRenderer } from './CanvasGridRenderer.tsx';
import { CpuInspector } from './CpuInspector.tsx';
import { SimulationToolbar } from './SimulationToolbar.tsx';
import './styles.css';

/**
 * Layer 3 — Root Presentation Component integrating the interactive HTML5 Canvas Wireworld
 * renderer and simulation playback toolbar over {@link SimulatorService}.
 */
export function App() {
  const meta = getAppMetadata();
  const serviceRef = useRef<SimulatorService | null>(null);
  if (serviceRef.current === null) {
    const svc = new SimulatorService(64);
    svc.loadPreset('fibonacci');
    serviceRef.current = svc;
  }

  const [snapshot, setSnapshot] = useState<SimulatorServiceSnapshot>(() =>
    serviceRef.current!.getSnapshot(),
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedHz, setSpeedHz] = useState(12);

  const syncSnapshot = useCallback((): void => {
    if (serviceRef.current) {
      setSnapshot(serviceRef.current.getSnapshot());
    }
  }, []);

  const handleStepTick = useCallback((): void => {
    serviceRef.current?.stepCaTicks(1);
    syncSnapshot();
  }, [syncSnapshot]);

  const handleStepInstruction = useCallback((): void => {
    setIsPlaying(false);
    serviceRef.current?.stepInstruction();
    syncSnapshot();
  }, [syncSnapshot]);

  const handleReset = useCallback((): void => {
    setIsPlaying(false);
    serviceRef.current?.loadPreset('fibonacci');
    syncSnapshot();
  }, [syncSnapshot]);

  const handlePatchRamByte = useCallback(
    (addressInput: string, valueInput: string): void => {
      serviceRef.current?.patchRamByte(addressInput, valueInput);
      syncSnapshot();
    },
    [syncSnapshot],
  );

  useEffect(() => {
    if (!isPlaying) {
      return undefined;
    }
    const intervalMs = Math.max(16, Math.round(1000 / speedHz));
    const timer = window.setInterval(() => {
      serviceRef.current?.stepCaTicks(1);
      syncSnapshot();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speedHz, syncSnapshot]);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: '100vh',
        padding: '14px 18px',
        gap: '12px',
        backgroundColor: '#090d14',
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          borderBottom: '1px solid #1e293b',
          paddingBottom: '10px',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: '#f8fafc' }}>
            {meta.name}
          </h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: '#94a3b8' }}>
            4-state Wireworld Cellular Automaton Hardware Simulator · v{meta.version}
          </p>
        </div>

        <div
          style={{
            display: 'flex',
            gap: '8px',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: '12px',
            color: '#94a3b8',
          }}
        >
          <span>R0–R3: [{snapshot.cpu.registers.join(', ')}]</span>
          <span>AC: {snapshot.cpu.ac}</span>
        </div>
      </header>

      <SimulationToolbar
        isPlaying={isPlaying}
        isHalted={snapshot.isHalted}
        tick={snapshot.caTick}
        cycleCount={snapshot.cpu.cycleCount}
        phase={snapshot.cpu.phase}
        pc={snapshot.cpu.pc}
        speedHz={speedHz}
        onTogglePlay={() => setIsPlaying((prev) => !prev)}
        onStepTick={handleStepTick}
        onStepInstruction={handleStepInstruction}
        onSpeedChange={setSpeedHz}
        onReset={handleReset}
      />

      {snapshot.lastIssue ? (
        <div
          role="alert"
          style={{
            backgroundColor: 'rgba(127, 29, 29, 0.35)',
            border: '1px solid #dc2626',
            color: '#fecaca',
            borderRadius: '8px',
            padding: '8px 12px',
            fontSize: '13px',
          }}
        >
          {formatValidationIssue(snapshot.lastIssue)}
        </div>
      ) : null}

      <main
        style={{
          flex: 1,
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.45fr) minmax(320px, 1fr)',
          gap: '12px',
          minHeight: '460px',
        }}
      >
        <CanvasGridRenderer
          grid={snapshot.caGrid}
          tick={snapshot.caTick}
          regions={snapshot.caRegions}
        />
        <CpuInspector
          cpu={snapshot.cpu}
          ram={snapshot.ram}
          onPatchRamByte={handlePatchRamByte}
        />
      </main>
    </div>
  );
}
