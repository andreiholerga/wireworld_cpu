import { useCallback, useEffect, useRef, useState } from 'react';
import { type ModuleRegion } from '../core/index.ts';
import {
  BUILTIN_PROGRAMS,
  SimulatorService,
  type SimulatorServiceSnapshot,
  formatValidationIssue,
  getAppMetadata,
} from '../services/index.ts';
import { AssemblyEditor } from './AssemblyEditor.tsx';
import { CanvasGridRenderer } from './CanvasGridRenderer.tsx';
import { ComponentPlayground } from './ComponentPlayground.tsx';
import { CpuInspector } from './CpuInspector.tsx';
import { ElectronLegend } from './ElectronLegend.tsx';
import { SimulationToolbar } from './SimulationToolbar.tsx';
import './styles.css';

type ActiveTab = 'cpu' | 'playground';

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
  const [activeTab, setActiveTab] = useState<ActiveTab>('cpu');
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedHz, setSpeedHz] = useState(12);
  const [activePresetId, setActivePresetId] = useState('fibonacci');
  const [asmSource, setAsmSource] = useState(
    () => BUILTIN_PROGRAMS.find((p) => p.id === 'fibonacci')!.source,
  );
  const [focusedModuleName, setFocusedModuleName] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(0);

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
    serviceRef.current?.assembleAndLoad(asmSource);
    syncSnapshot();
  }, [asmSource, syncSnapshot]);

  const handlePatchRamByte = useCallback(
    (addressInput: string, valueInput: string): void => {
      serviceRef.current?.patchRamByte(addressInput, valueInput);
      syncSnapshot();
    },
    [syncSnapshot],
  );

  const handleSourceChange = useCallback((nextSource: string): void => {
    setAsmSource(nextSource);
    setActivePresetId('custom');
  }, []);

  const handleSelectPreset = useCallback(
    (presetId: string): void => {
      const found = BUILTIN_PROGRAMS.find((p) => p.id === presetId);
      if (found) {
        setIsPlaying(false);
        setActivePresetId(found.id);
        setAsmSource(found.source);
        serviceRef.current?.loadPreset(found.id);
        syncSnapshot();
      }
    },
    [syncSnapshot],
  );

  const handleAssembleAndLoad = useCallback(
    (source: string): void => {
      setIsPlaying(false);
      serviceRef.current?.assembleAndLoad(source);
      syncSnapshot();
    },
    [syncSnapshot],
  );

  const handleRunProgram = useCallback((): void => {
    setIsPlaying(false);
    serviceRef.current?.runProgram(250);
    syncSnapshot();
  }, [syncSnapshot]);

  const handleFocusModule = useCallback((moduleName: string | null): void => {
    setFocusedModuleName(moduleName);
    setFocusKey((prev) => prev + 1);
  }, []);

  const focusedRegion: ModuleRegion | null =
    focusedModuleName ? (snapshot.caRegions.get(focusedModuleName) ?? null) : null;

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
    <div className="ww-shell">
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

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <nav aria-label="Workspace tabs" style={{ display: 'flex', gap: '6px' }}>
            {(
              [
                { id: 'cpu', label: 'Von Neumann CPU' },
                { id: 'playground', label: 'Component Playground' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setActiveTab(tab.id);
                  }}
                  style={{
                    backgroundColor: active ? '#0369a1' : '#1e293b',
                    border: `1px solid ${active ? '#38bdf8' : '#334155'}`,
                    color: active ? '#f0f9ff' : '#cbd5e1',
                    borderRadius: '7px',
                    padding: '6px 12px',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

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
        </div>
      </header>

      {activeTab === 'playground' ? (
        <ComponentPlayground />
      ) : (
        <>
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

          <ElectronLegend
            counts={snapshot.caGrid.countStates()}
            regions={snapshot.caRegions}
            activeModule={focusedModuleName}
            onFocusModule={handleFocusModule}
          />

          <main className="ww-main-grid">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minHeight: 0 }}>
              <div style={{ flex: 1, minHeight: '380px' }}>
                <CanvasGridRenderer
                  grid={snapshot.caGrid}
                  tick={snapshot.caTick}
                  regions={snapshot.caRegions}
                  focusRegion={focusedRegion}
                  focusKey={focusKey}
                />
              </div>
              <AssemblyEditor
                source={asmSource}
                activePresetId={activePresetId}
                pc={snapshot.cpu.pc}
                assembled={snapshot.assembled}
                issue={snapshot.lastIssue}
                onSourceChange={handleSourceChange}
                onSelectPreset={handleSelectPreset}
                onAssembleAndLoad={handleAssembleAndLoad}
                onRunProgram={handleRunProgram}
              />
            </div>
            <CpuInspector
              cpu={snapshot.cpu}
              ram={snapshot.ram}
              onPatchRamByte={handlePatchRamByte}
              ramError={
                snapshot.lastIssue &&
                (snapshot.lastIssue.code === 'OUT_OF_BOUNDS_RAM' ||
                  snapshot.lastIssue.code === 'INVALID_BYTE')
                  ? formatValidationIssue(snapshot.lastIssue)
                  : null
              }
            />
          </main>
        </>
      )}
    </div>
  );
}
