import {
  type CSSProperties,
  type MouseEvent,
  type WheelEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CellState,
  type Grid,
  type ModuleRegion,
  type SignalProbe,
} from '../core/index.ts';

/**
 * Props for the interactive HTML5 Canvas Wireworld cellular automaton renderer.
 */
export interface CanvasGridRendererProps {
  /** Current immutable or live Wireworld {@link Grid} snapshot to render. */
  readonly grid: Grid;
  /** Optional simulation generation tick count displayed in the canvas HUD. */
  readonly tick?: number;
  /** Optional named architectural subsystem boxes (`ALU`, `EU`, `BIU`, `RAM`, `REGISTERS`). */
  readonly regions?: ReadonlyMap<string, ModuleRegion>;
  /** Optional signal probe pins overlaid on the grid (`CLK`, `D0..D7`, `OUT0..OUT7`, etc.). */
  readonly probes?: ReadonlyMap<string, SignalProbe>;
  /** Optional target region to frame automatically whenever `focusKey` increments. */
  readonly focusRegion?: ModuleRegion | null;
  /** Incrementing token allowing repeated zooms to the same region or full-view reset. */
  readonly focusKey?: number;
  /** Optional accessible label for the canvas container. */
  readonly ariaLabel?: string;
}

interface CameraState {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly cellSize: number;
}

interface HoveredCell {
  readonly x: number;
  readonly y: number;
  readonly state: number;
}

const MIN_CELL_SIZE = 1.5;
const MAX_CELL_SIZE = 36;

const STATE_PALETTE = {
  background: '#090d14',
  boardFill: '#0e1420',
  boardBorder: '#1f293b',
  gridLine: 'rgba(148, 163, 184, 0.12)',
  conductor: '#d97724',
  conductorBorder: '#f59e0b',
  electronHead: '#38bdf8',
  electronHeadCore: '#e0f2fe',
  electronHeadGlow: 'rgba(56, 189, 248, 0.72)',
  electronTail: '#ef4444',
  electronTailGlow: 'rgba(239, 68, 68, 0.5)',
  regionStroke: 'rgba(148, 163, 184, 0.36)',
  regionFill: 'rgba(15, 23, 42, 0.24)',
  regionText: '#cbd5e1',
  probeIdle: '#94a3b8',
  probeHigh: '#38bdf8',
} as const;

const STATE_LABELS: readonly string[] = [
  'Empty',
  'Conductor (Copper)',
  'Electron Head',
  'Electron Tail',
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function computeFitCamera(
  viewportW: number,
  viewportH: number,
  targetX: number,
  targetY: number,
  targetW: number,
  targetH: number,
): CameraState {
  if (viewportW <= 0 || viewportH <= 0 || targetW <= 0 || targetH <= 0) {
    return { offsetX: 16, offsetY: 16, cellSize: 4 };
  }
  const padding = 24;
  const availW = Math.max(32, viewportW - padding * 2);
  const availH = Math.max(32, viewportH - padding * 2);
  const cellSize = clamp(Math.min(availW / targetW, availH / targetH), MIN_CELL_SIZE, MAX_CELL_SIZE);
  const offsetX = viewportW / 2 - (targetX + targetW / 2) * cellSize;
  const offsetY = viewportH / 2 - (targetY + targetH / 2) * cellSize;
  return { offsetX, offsetY, cellSize };
}

/**
 * Interactive HTML5 Canvas Wireworld renderer supporting smooth cursor-anchored zoom,
 * pointer-drag panning, fit-to-view reset, subsystem region frames, electron-glow shading,
 * and live signal probe overlays.
 */
export function CanvasGridRenderer({
  grid,
  tick = 0,
  regions,
  probes,
  focusRegion = null,
  focusKey = 0,
  ariaLabel = 'Wireworld cellular automaton canvas',
}: CanvasGridRendererProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragOriginRef = useRef<{ clientX: number; clientY: number; offsetX: number; offsetY: number } | null>(null);

  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: 800,
    height: 480,
  });
  const [camera, setCamera] = useState<CameraState>(() =>
    computeFitCamera(800, 480, 0, 0, grid.width, grid.height),
  );
  const [showProbes, setShowProbes] = useState(true);
  const [showRegions, setShowRegions] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [hovered, setHovered] = useState<HoveredCell | null>(null);

  const counts = useMemo(() => grid.countStates(), [grid]);

  const fitToFullGrid = useCallback(() => {
    setCamera(computeFitCamera(viewport.width, viewport.height, 0, 0, grid.width, grid.height));
  }, [viewport.width, viewport.height, grid.width, grid.height]);

  // Keep viewport metrics synchronized cleanly via ResizeObserver.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    const updateSize = (): void => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewport({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Re-fit when grid dimensions change (e.g. switching CPU floorplan <-> Playground gate).
  useEffect(() => {
    setCamera(computeFitCamera(viewport.width, viewport.height, 0, 0, grid.width, grid.height));
    // Intentionally refit only on grid dimensions change or focusRegion change, not every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid.width, grid.height]);

  // Frame explicitly selected module region or restore full grid view when triggered externally.
  useEffect(() => {
    if (focusKey === 0 && !focusRegion) {
      return;
    }
    if (!focusRegion) {
      setCamera(computeFitCamera(viewport.width, viewport.height, 0, 0, grid.width, grid.height));
      return;
    }
    setCamera(
      computeFitCamera(
        viewport.width,
        viewport.height,
        focusRegion.x,
        focusRegion.y,
        focusRegion.width,
        focusRegion.height,
      ),
    );
  }, [focusRegion, focusKey, viewport.width, viewport.height, grid.width, grid.height]);

  // Draw current CA frame onto HiDPI HTML5 Canvas.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targetPxW = Math.max(1, Math.floor(viewport.width * dpr));
    const targetPxH = Math.max(1, Math.floor(viewport.height * dpr));
    if (canvas.width !== targetPxW || canvas.height !== targetPxH) {
      canvas.width = targetPxW;
      canvas.height = targetPxH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Deep dark background
    ctx.fillStyle = STATE_PALETTE.background;
    ctx.fillRect(0, 0, viewport.width, viewport.height);

    const { offsetX, offsetY, cellSize } = camera;

    // 2. Grid PCB board bounds
    const boardW = grid.width * cellSize;
    const boardH = grid.height * cellSize;
    ctx.fillStyle = STATE_PALETTE.boardFill;
    ctx.fillRect(offsetX, offsetY, boardW, boardH);
    ctx.strokeStyle = STATE_PALETTE.boardBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(offsetX, offsetY, boardW, boardH);

    // Compute visible cell window to skip offscreen iterations
    const minX = Math.max(0, Math.floor(-offsetX / cellSize));
    const minY = Math.max(0, Math.floor(-offsetY / cellSize));
    const maxX = Math.min(grid.width - 1, Math.ceil((viewport.width - offsetX) / cellSize));
    const maxY = Math.min(grid.height - 1, Math.ceil((viewport.height - offsetY) / cellSize));

    // 3. Subsystem regions behind wires
    if (showRegions && regions && regions.size > 0) {
      ctx.save();
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      for (const region of regions.values()) {
        const rx = offsetX + region.x * cellSize;
        const ry = offsetY + region.y * cellSize;
        const rw = region.width * cellSize;
        const rh = region.height * cellSize;

        const isFocused = focusRegion?.name === region.name;
        ctx.fillStyle = isFocused ? 'rgba(14, 116, 144, 0.22)' : STATE_PALETTE.regionFill;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = isFocused ? '#38bdf8' : STATE_PALETTE.regionStroke;
        ctx.lineWidth = isFocused ? 1.5 : 1;
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.setLineDash([]);

        ctx.fillStyle = isFocused ? '#7dd3fc' : STATE_PALETTE.regionText;
        ctx.fillText(region.name, rx + 6, ry + 14);
      }
      ctx.restore();
    }

    // 4. Fine gridlines when zoomed in cleanly
    if (cellSize >= 7) {
      ctx.strokeStyle = STATE_PALETTE.gridLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = minX; gx <= maxX + 1; gx += 1) {
        const px = offsetX + gx * cellSize;
        ctx.moveTo(px, offsetY + minY * cellSize);
        ctx.lineTo(px, offsetY + (maxY + 1) * cellSize);
      }
      for (let gy = minY; gy <= maxY + 1; gy += 1) {
        const py = offsetY + gy * cellSize;
        ctx.moveTo(offsetX + minX * cellSize, py);
        ctx.lineTo(offsetX + (maxX + 1) * cellSize, py);
      }
      ctx.stroke();
    }

    // 5. Render conductors first, then glowing electron tails & heads on top
    const inset = cellSize >= 5 ? 0.6 : 0;
    const drawSize = Math.max(1, cellSize - inset * 2);

    ctx.fillStyle = STATE_PALETTE.conductor;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        if (grid.get(x, y) === CellState.Conductor) {
          ctx.fillRect(offsetX + x * cellSize + inset, offsetY + y * cellSize + inset, drawSize, drawSize);
        }
      }
    }

    // Tails
    ctx.save();
    ctx.shadowColor = STATE_PALETTE.electronTailGlow;
    ctx.shadowBlur = cellSize >= 4 ? 6 : 2;
    ctx.fillStyle = STATE_PALETTE.electronTail;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        if (grid.get(x, y) === CellState.ElectronTail) {
          ctx.fillRect(offsetX + x * cellSize + inset, offsetY + y * cellSize + inset, drawSize, drawSize);
        }
      }
    }
    ctx.restore();

    // Heads (brightest electric cyan glow)
    ctx.save();
    ctx.shadowColor = STATE_PALETTE.electronHeadGlow;
    ctx.shadowBlur = cellSize >= 4 ? 10 : 4;
    ctx.fillStyle = STATE_PALETTE.electronHead;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        if (grid.get(x, y) === CellState.ElectronHead) {
          const px = offsetX + x * cellSize + inset;
          const py = offsetY + y * cellSize + inset;
          ctx.fillRect(px, py, drawSize, drawSize);
          if (cellSize >= 6) {
            ctx.fillStyle = STATE_PALETTE.electronHeadCore;
            ctx.fillRect(px + drawSize * 0.25, py + drawSize * 0.25, drawSize * 0.5, drawSize * 0.5);
            ctx.fillStyle = STATE_PALETTE.electronHead;
          }
        }
      }
    }
    ctx.restore();

    // 6. Signal probe overlays
    if (showProbes && probes && probes.size > 0) {
      ctx.save();
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      for (const probe of probes.values()) {
        const px = offsetX + (probe.x + 0.5) * cellSize;
        const py = offsetY + (probe.y + 0.5) * cellSize;
        if (px < -40 || py < -20 || px > viewport.width + 40 || py > viewport.height + 20) {
          continue;
        }
        const high = grid.get(probe.x, probe.y) === CellState.ElectronHead;
        ctx.strokeStyle = high ? STATE_PALETTE.probeHigh : STATE_PALETTE.probeIdle;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(3, cellSize * 0.45), 0, Math.PI * 2);
        ctx.stroke();

        if (cellSize >= 4) {
          const tag = probe.name;
          ctx.fillStyle = high ? 'rgba(14, 116, 144, 0.9)' : 'rgba(15, 23, 42, 0.85)';
          const textW = ctx.measureText(tag).width + 8;
          ctx.fillRect(px + 6, py - 9, textW, 14);
          ctx.fillStyle = high ? '#e0f2fe' : '#cbd5e1';
          ctx.fillText(tag, px + 10, py + 1);
        }
      }
      ctx.restore();
    }

    ctx.restore();
  }, [grid, camera, viewport, regions, probes, showProbes, showRegions, focusRegion]);

  const zoomAtPoint = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    const anchorX =
      clientX !== undefined && rect ? clientX - rect.left : viewport.width / 2;
    const anchorY =
      clientY !== undefined && rect ? clientY - rect.top : viewport.height / 2;

    setCamera((prev) => {
      const nextSize = clamp(prev.cellSize * factor, MIN_CELL_SIZE, MAX_CELL_SIZE);
      const scaleRatio = nextSize / prev.cellSize;
      return {
        cellSize: nextSize,
        offsetX: anchorX - (anchorX - prev.offsetX) * scaleRatio,
        offsetY: anchorY - (anchorY - prev.offsetY) * scaleRatio,
      };
    });
  }, [viewport.width, viewport.height]);

  const handleWheel = (event: WheelEvent<HTMLCanvasElement>): void => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoomAtPoint(factor, event.clientX, event.clientY);
  };

  const handleMouseDown = (event: MouseEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0 && event.button !== 1) {
      return;
    }
    dragOriginRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      offsetX: camera.offsetX,
      offsetY: camera.offsetY,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (event: MouseEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const gx = Math.floor((event.clientX - rect.left - camera.offsetX) / camera.cellSize);
      const gy = Math.floor((event.clientY - rect.top - camera.offsetY) / camera.cellSize);
      if (gx >= 0 && gy >= 0 && gx < grid.width && gy < grid.height) {
        setHovered({ x: gx, y: gy, state: grid.get(gx, gy) });
      } else {
        setHovered(null);
      }
    }

    const origin = dragOriginRef.current;
    if (!origin) {
      return;
    }
    setCamera((prev) => ({
      ...prev,
      offsetX: origin.offsetX + (event.clientX - origin.clientX),
      offsetY: origin.offsetY + (event.clientY - origin.clientY),
    }));
  };

  const endDrag = (): void => {
    dragOriginRef.current = null;
    setIsDragging(false);
  };

  const zoomPercent = Math.round((camera.cellSize / 4) * 100);

  return (
    <div
      ref={containerRef}
      aria-label={ariaLabel}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: '360px',
        backgroundColor: STATE_PALETTE.background,
        borderRadius: '10px',
        border: '1px solid #1e293b',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      <canvas
        ref={canvasRef}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={endDrag}
        onMouseLeave={() => {
          endDrag();
          setHovered(null);
        }}
        onDoubleClick={fitToFullGrid}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          cursor: isDragging ? 'grabbing' : 'grab',
        }}
      />

      {/* Top-right viewport zoom & overlay controls */}
      <div
        style={{
          position: 'absolute',
          top: '10px',
          right: '10px',
          display: 'flex',
          gap: '6px',
          alignItems: 'center',
          backgroundColor: 'rgba(15, 23, 42, 0.85)',
          backdropFilter: 'blur(6px)',
          padding: '6px 8px',
          borderRadius: '8px',
          border: '1px solid #334155',
          fontSize: '12px',
          color: '#e2e8f0',
        }}
      >
        <button type="button" onClick={() => zoomAtPoint(1.25)} title="Zoom in" style={hudButtonStyle}>
          +
        </button>
        <button type="button" onClick={() => zoomAtPoint(0.8)} title="Zoom out" style={hudButtonStyle}>
          −
        </button>
        <button type="button" onClick={fitToFullGrid} title="Fit circuit to canvas" style={hudButtonStyle}>
          Fit ({zoomPercent}%)
        </button>
        {regions && regions.size > 0 ? (
          <button
            type="button"
            onClick={() => setShowRegions((prev) => !prev)}
            style={{
              ...hudButtonStyle,
              borderColor: showRegions ? '#38bdf8' : '#475569',
              color: showRegions ? '#7dd3fc' : '#94a3b8',
            }}
          >
            Regions
          </button>
        ) : null}
        {probes && probes.size > 0 ? (
          <button
            type="button"
            onClick={() => setShowProbes((prev) => !prev)}
            style={{
              ...hudButtonStyle,
              borderColor: showProbes ? '#38bdf8' : '#475569',
              color: showProbes ? '#7dd3fc' : '#94a3b8',
            }}
          >
            Probes
          </button>
        ) : null}
      </div>

      {/* Bottom-left live telemetry & hover coordinates */}
      <div
        style={{
          position: 'absolute',
          bottom: '10px',
          left: '10px',
          display: 'flex',
          gap: '12px',
          flexWrap: 'wrap',
          backgroundColor: 'rgba(15, 23, 42, 0.85)',
          backdropFilter: 'blur(6px)',
          padding: '6px 10px',
          borderRadius: '8px',
          border: '1px solid #334155',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: '11px',
          color: '#cbd5e1',
        }}
      >
        <span>
          {grid.width}×{grid.height}
        </span>
        <span>Tick: {tick}</span>
        <span style={{ color: STATE_PALETTE.conductor }}>Copper: {counts.conductor}</span>
        <span style={{ color: STATE_PALETTE.electronHead }}>Heads: {counts.electronHead}</span>
        <span style={{ color: STATE_PALETTE.electronTail }}>Tails: {counts.electronTail}</span>
        {hovered ? (
          <span style={{ color: '#f8fafc' }}>
            ({hovered.x}, {hovered.y}) · {STATE_LABELS[hovered.state]}
          </span>
        ) : null}
      </div>
    </div>
  );
}

const hudButtonStyle: CSSProperties = {
  backgroundColor: '#1e293b',
  color: '#e2e8f0',
  border: '1px solid #475569',
  borderRadius: '6px',
  padding: '3px 8px',
  fontSize: '11px',
  fontWeight: 600,
  cursor: 'pointer',
};
