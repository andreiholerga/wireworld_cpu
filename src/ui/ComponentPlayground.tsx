import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { WireworldSimulator } from '../core/index.ts';
import {
  PLAYGROUND_COMPONENTS,
  type PlaygroundComponentId,
  type PlaygroundInputs,
  type PlaygroundInstance,
  buildPlaygroundInstance,
  parsePlaygroundByte,
} from '../services/index.ts';
import { CanvasGridRenderer } from './CanvasGridRenderer.tsx';
import { ElectronLegend } from './ElectronLegend.tsx';

const cardStyle: CSSProperties = {
  backgroundColor: '#111827',
  border: '1px solid #1f2937',
  borderRadius: '10px',
  padding: '12px 14px',
  color: '#e5e7eb',
};

const monoStyle: CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
};

const INITIAL_INPUTS: PlaygroundInputs = {
  bitA: true,
  bitB: false,
  carryIn: true,
  byteA: 42,
  byteB: 19,
  writeEnable: true,
  readEnable: true,
};

/**
 * Isolated Wireworld Component Playground allowing inspection of gates (`NOT`, `AND`, `OR`, `XOR`),
 * Half-Adder, Full-Adder, 8-bit Ripple-Carry Adder, and 8-bit Clocked Register with interactive
 * input pulse stimuli, single-tick stepping, playback, and latency fast-forwarding.
 */
export function ComponentPlayground() {
  const [selectedId, setSelectedId] = useState<PlaygroundComponentId>('full-adder');
  const [inputs, setInputs] = useState<PlaygroundInputs>(INITIAL_INPUTS);
  const [byteAStr, setByteAStr] = useState('42');
  const [byteBStr, setByteBStr] = useState('19');
  const [inputError, setInputError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const instanceRef = useRef<PlaygroundInstance>(
    buildPlaygroundInstance('full-adder', INITIAL_INPUTS),
  );
  const simRef = useRef<WireworldSimulator>(
    new WireworldSimulator(instanceRef.current.initialGrid),
  );

  const [renderTick, setRenderTick] = useState(0);
  const [gridSnap, setGridSnap] = useState(() => simRef.current.snapshot());

  const rebuildAndPulse = useCallback(
    (id: PlaygroundComponentId, nextInputs: PlaygroundInputs): void => {
      setIsPlaying(false);
      const nextInstance = buildPlaygroundInstance(id, nextInputs);
      instanceRef.current = nextInstance;
      simRef.current = new WireworldSimulator(nextInstance.initialGrid);
      setGridSnap(simRef.current.snapshot());
      setRenderTick(0);
    },
    [],
  );

  const handleSelectComponent = (id: PlaygroundComponentId): void => {
    setSelectedId(id);
    setByteAStr(String(inputs.byteA));
    setByteBStr(String(inputs.byteB));
    setInputError(null);
    rebuildAndPulse(id, inputs);
  };

  const toggleBoolInput = (field: 'bitA' | 'bitB' | 'carryIn' | 'writeEnable' | 'readEnable'): void => {
    const nextInputs: PlaygroundInputs = { ...inputs, [field]: !inputs[field] };
    setInputs(nextInputs);
    rebuildAndPulse(selectedId, nextInputs);
  };

  const handleApplyBytes = (): void => {
    const aRes = parsePlaygroundByte(byteAStr, 'Operand A');
    if (!aRes.ok) {
      setInputError(aRes.message);
      return;
    }
    const bRes = parsePlaygroundByte(byteBStr, 'Operand B');
    if (!bRes.ok) {
      setInputError(bRes.message);
      return;
    }
    setInputError(null);
    const nextInputs: PlaygroundInputs = { ...inputs, byteA: aRes.value, byteB: bRes.value };
    setInputs(nextInputs);
    rebuildAndPulse(selectedId, nextInputs);
  };

  const handleStepTick = useCallback((): void => {
    simRef.current.step(1);
    setGridSnap(simRef.current.snapshot());
    setRenderTick(simRef.current.tick);
  }, []);

  const handleRunToOutput = (): void => {
    setIsPlaying(false);
    const remaining = instanceRef.current.targetTicks - simRef.current.tick;
    if (remaining > 0) {
      simRef.current.step(remaining);
      setGridSnap(simRef.current.snapshot());
      setRenderTick(simRef.current.tick);
    }
  };

  useEffect(() => {
    if (!isPlaying) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      handleStepTick();
    }, 65);
    return () => window.clearInterval(timer);
  }, [isPlaying, handleStepTick]);

  const currentSpec = instanceRef.current.spec;
  const outputSummary = instanceRef.current.summarizeOutputs(gridSnap);

  return (
    <section
      aria-label="Wireworld Component Playground"
      style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, minHeight: 0 }}
    >
      {/* Selector strip */}
      <div
        style={{
          ...cardStyle,
          display: 'flex',
          flexWrap: 'wrap',
          gap: '8px',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {PLAYGROUND_COMPONENTS.map((comp) => {
            const active = comp.id === selectedId;
            return (
              <button
                key={comp.id}
                type="button"
                onClick={() => handleSelectComponent(comp.id)}
                title={comp.description}
                style={{
                  backgroundColor: active ? '#0369a1' : '#1e293b',
                  border: `1px solid ${active ? '#38bdf8' : '#334155'}`,
                  color: active ? '#f0f9ff' : '#cbd5e1',
                  borderRadius: '7px',
                  padding: '6px 11px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {comp.name}
              </button>
            );
          })}
        </div>

        <span style={{ ...monoStyle, fontSize: '12px', color: '#7dd3fc' }}>
          Latency: {instanceRef.current.targetTicks} ticks
        </span>
      </div>

      {/* Interactive stimuli & output panel */}
      <div
        style={{
          ...cardStyle,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#94a3b8' }}>INPUTS:</span>

          {selectedId === 'adder8' || selectedId === 'register8' ? (
            <>
              <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                <span>{selectedId === 'register8' ? 'DATA' : 'A'}</span>
                <input
                  type="text"
                  value={byteAStr}
                  onChange={(e) => setByteAStr(e.target.value)}
                  aria-label="Playground byte A input"
                  style={inputBoxStyle}
                />
              </label>

              {selectedId === 'adder8' ? (
                <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                  <span>B</span>
                  <input
                    type="text"
                    value={byteBStr}
                    onChange={(e) => setByteBStr(e.target.value)}
                    aria-label="Playground byte B input"
                    style={inputBoxStyle}
                  />
                </label>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => toggleBoolInput('writeEnable')}
                    style={toggleButtonStyle(inputs.writeEnable)}
                  >
                    WE = {inputs.writeEnable ? '1' : '0'}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleBoolInput('readEnable')}
                    style={toggleButtonStyle(inputs.readEnable)}
                  >
                    RE = {inputs.readEnable ? '1' : '0'}
                  </button>
                </>
              )}

              <button type="button" onClick={handleApplyBytes} style={actionButtonStyle('#0f766e', '#14b8a6')}>
                Apply &amp; Pulse
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => toggleBoolInput('bitA')}
                style={toggleButtonStyle(inputs.bitA)}
              >
                A = {inputs.bitA ? '1' : '0'}
              </button>
              {selectedId !== 'not' ? (
                <button
                  type="button"
                  onClick={() => toggleBoolInput('bitB')}
                  style={toggleButtonStyle(inputs.bitB)}
                >
                  B = {inputs.bitB ? '1' : '0'}
                </button>
              ) : (
                <span style={{ ...monoStyle, fontSize: '11px', color: '#38bdf8' }}>CLK = 1</span>
              )}
              {selectedId === 'full-adder' ? (
                <button
                  type="button"
                  onClick={() => toggleBoolInput('carryIn')}
                  style={toggleButtonStyle(inputs.carryIn)}
                >
                  CIN = {inputs.carryIn ? '1' : '0'}
                </button>
              ) : null}
            </>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            style={actionButtonStyle(isPlaying ? '#0369a1' : '#0f766e', isPlaying ? '#38bdf8' : '#14b8a6')}
          >
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button type="button" onClick={handleStepTick} disabled={isPlaying} style={actionButtonStyle('#1e293b', '#334155')}>
            Step Tick
          </button>
          <button
            type="button"
            onClick={handleRunToOutput}
            style={actionButtonStyle('#1d4ed8', '#3b82f6')}
          >
            Run to Output ({instanceRef.current.targetTicks}t)
          </button>
          <button
            type="button"
            onClick={() => {
              setByteAStr(String(inputs.byteA));
              setByteBStr(String(inputs.byteB));
              setInputError(null);
              rebuildAndPulse(selectedId, inputs);
            }}
            style={actionButtonStyle('#1e293b', '#334155')}
          >
            Reset Pulse
          </button>

          <span
            style={{
              ...monoStyle,
              backgroundColor: '#0f172a',
              border: '1px solid #0284c7',
              borderRadius: '6px',
              padding: '5px 10px',
              fontSize: '12px',
              color: '#e0f2fe',
            }}
          >
            {outputSummary}
          </span>
        </div>
      </div>

      {inputError ? (
        <div
          role="alert"
          style={{
            ...monoStyle,
            backgroundColor: 'rgba(127, 29, 29, 0.35)',
            border: '1px solid #ef4444',
            color: '#fecaca',
            borderRadius: '8px',
            padding: '7px 10px',
            fontSize: '12px',
          }}
        >
          {inputError}
        </div>
      ) : null}

      <div style={{ fontSize: '12px', color: '#94a3b8' }}>
        <strong style={{ color: '#e2e8f0' }}>{currentSpec.name}:</strong> {currentSpec.description}
      </div>

      <ElectronLegend counts={gridSnap.countStates()} />

      <div style={{ flex: 1, minHeight: '420px' }}>
        <CanvasGridRenderer
          grid={gridSnap}
          tick={renderTick}
          regions={instanceRef.current.circuit.regions}
          probes={instanceRef.current.circuit.probes}
          ariaLabel={`${currentSpec.name} Wireworld canvas`}
        />
      </div>
    </section>
  );
}

const inputBoxStyle: CSSProperties = {
  width: '68px',
  backgroundColor: '#090d14',
  border: '1px solid #334155',
  borderRadius: '6px',
  padding: '4px 7px',
  color: '#f8fafc',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: '12px',
};

function toggleButtonStyle(active: boolean): CSSProperties {
  return {
    backgroundColor: active ? 'rgba(14, 116, 144, 0.45)' : '#1e293b',
    border: `1px solid ${active ? '#38bdf8' : '#475569'}`,
    color: active ? '#e0f2fe' : '#cbd5e1',
    borderRadius: '6px',
    padding: '5px 10px',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '12px',
    fontWeight: 700,
    cursor: 'pointer',
  };
}

function actionButtonStyle(bg: string, border: string): CSSProperties {
  return {
    backgroundColor: bg,
    border: `1px solid ${border}`,
    color: '#f8fafc',
    borderRadius: '6px',
    padding: '5px 10px',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  };
}
