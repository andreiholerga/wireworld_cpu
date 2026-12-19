import { type CSSProperties } from 'react';
import type { CellStateCounts, ModuleRegion } from '../core/index.ts';

/**
 * Props for {@link ElectronLegend}.
 */
export interface ElectronLegendProps {
  /** Live cell state counts computed from the displayed Wireworld grid. */
  readonly counts: CellStateCounts;
  /** Optional subsystem module regions enabling `ALU`, `RAM`, `BIU`, `EU` zoom shortcuts. */
  readonly regions?: ReadonlyMap<string, ModuleRegion>;
  /** Name of the currently focused module region, or `'FULL'` / `null`. */
  readonly activeModule?: string | null;
  /** Triggered when a user selects a module zoom shortcut or `'FULL'`. */
  readonly onFocusModule?: (moduleName: string | null) => void;
}

const MODULE_SHORTCUT_ORDER = ['ALU', 'RAM', 'BIU', 'EU', 'REGISTERS'] as const;

const barStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '10px',
  backgroundColor: '#111827',
  border: '1px solid #1f2937',
  borderRadius: '10px',
  padding: '8px 14px',
  color: '#e5e7eb',
};

const monoStyle: CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
};

interface LegendRuleItem {
  readonly stateId: number;
  readonly label: string;
  readonly swatch: string;
  readonly glow?: string;
  readonly rule: string;
  readonly count: number;
}

/**
 * Live 4-state Wireworld electron-path legend and subsystem zoom-to-module shortcut bar
 * (`ALU`, `RAM`, `BIU`, `EU`, `REGISTERS`, `Full CPU`).
 */
export function ElectronLegend({
  counts,
  regions,
  activeModule = null,
  onFocusModule,
}: ElectronLegendProps) {
  const legendItems: readonly LegendRuleItem[] = [
    {
      stateId: 0,
      label: 'Empty',
      swatch: '#090d14',
      rule: 'Insulator (remains Empty)',
      count: counts.empty,
    },
    {
      stateId: 1,
      label: 'Conductor',
      swatch: '#d97724',
      rule: 'Becomes Head if 1 or 2 neighboring cells are Heads',
      count: counts.conductor,
    },
    {
      stateId: 2,
      label: 'Electron Head',
      swatch: '#38bdf8',
      glow: '0 0 8px rgba(56, 189, 248, 0.8)',
      rule: 'Always decays into Electron Tail on next tick',
      count: counts.electronHead,
    },
    {
      stateId: 3,
      label: 'Electron Tail',
      swatch: '#ef4444',
      glow: '0 0 6px rgba(239, 68, 68, 0.65)',
      rule: 'Always recovers to Conductor on next tick',
      count: counts.electronTail,
    },
  ];

  const availableShortcuts = regions
    ? MODULE_SHORTCUT_ORDER.filter((name) => regions.has(name))
    : [];

  return (
    <section aria-label="Wireworld electron legend and module shortcuts" style={barStyle}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
        <span
          style={{
            fontSize: '11px',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: '#94a3b8',
          }}
        >
          Electron Path
        </span>
        {legendItems.map((item) => (
          <div
            key={item.stateId}
            title={item.rule}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: '#0f172a',
              border: '1px solid #1e293b',
              borderRadius: '6px',
              padding: '3px 8px',
              fontSize: '11px',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '2px',
                backgroundColor: item.swatch,
                border: item.stateId === 0 ? '1px solid #475569' : '1px solid transparent',
                boxShadow: item.glow,
                display: 'inline-block',
              }}
            />
            <span style={{ color: '#e2e8f0', fontWeight: 600 }}>{item.label}</span>
            <span style={{ ...monoStyle, color: '#64748b', fontSize: '10px' }}>
              {item.count.toLocaleString()}
            </span>
          </div>
        ))}
      </div>

      {onFocusModule && availableShortcuts.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: '#94a3b8',
              marginRight: '2px',
            }}
          >
            Zoom Module
          </span>
          <button
            type="button"
            onClick={() => onFocusModule(null)}
            style={shortcutStyle(activeModule === null)}
          >
            Full CPU
          </button>
          {availableShortcuts.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => onFocusModule(name)}
              title={`Zoom canvas directly to ${name} subsystem`}
              style={shortcutStyle(activeModule === name)}
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function shortcutStyle(active: boolean): CSSProperties {
  return {
    backgroundColor: active ? '#0369a1' : '#1e293b',
    border: `1px solid ${active ? '#38bdf8' : '#334155'}`,
    color: active ? '#f0f9ff' : '#cbd5e1',
    borderRadius: '6px',
    padding: '4px 9px',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '11px',
    fontWeight: 700,
    cursor: 'pointer',
  };
}
