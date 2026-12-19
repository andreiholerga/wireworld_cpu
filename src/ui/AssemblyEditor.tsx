import { type CSSProperties } from 'react';
import {
  type AssembledProgram,
  BUILTIN_PROGRAMS,
  type ValidationIssue,
  formatValidationIssue,
} from '../services/index.ts';

/**
 * Props for {@link AssemblyEditor}.
 */
export interface AssemblyEditorProps {
  /** Current assembly source text displayed in the editor. */
  readonly source: string;
  /** Currently active preset ID if matching one of {@link BUILTIN_PROGRAMS}, or `'custom'`. */
  readonly activePresetId: string;
  /** Active Program Counter (`PC`) address used to highlight the next instruction to execute. */
  readonly pc: number;
  /** Compiled machine-code listing returned by the latest successful assembly pass. */
  readonly assembled: AssembledProgram | null;
  /** Inline validation or runtime trap diagnostic rendered inside the banner when non-null. */
  readonly issue: ValidationIssue | null;
  /** Called whenever the user edits assembly source text. */
  readonly onSourceChange: (nextSource: string) => void;
  /** Called when selecting one of the built-in presets (`Add & Store`, `Multiply & Divide`, `Fibonacci`). */
  readonly onSelectPreset: (presetId: string) => void;
  /** Assembles and loads current editor source into CPU RAM. */
  readonly onAssembleAndLoad: (source: string) => void;
  /** Executes the loaded program until `HLT`, trap, or cycle budget limit. */
  readonly onRunProgram: () => void;
}

const panelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
  backgroundColor: '#111827',
  border: '1px solid #1f2937',
  borderRadius: '10px',
  padding: '12px 14px',
  color: '#e5e7eb',
};

const monoStyle: CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
};

/**
 * Two-pass assembly editor & preset launcher (`Add & Store`, `Multiply & Divide`, `Fibonacci`)
 * featuring an inline non-crashing validation error banner and live `PC`-tracked machine code listing.
 */
export function AssemblyEditor({
  source,
  activePresetId,
  pc,
  assembled,
  issue,
  onSourceChange,
  onSelectPreset,
  onAssembleAndLoad,
  onRunProgram,
}: AssemblyEditorProps) {
  return (
    <section aria-label="Assembly Program Editor" style={panelStyle}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <h2
          style={{
            margin: 0,
            fontSize: '12px',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: '#94a3b8',
          }}
        >
          Assembly Program Editor
        </h2>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {BUILTIN_PROGRAMS.map((preset) => {
            const active = preset.id === activePresetId;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset.id)}
                title={preset.description}
                style={{
                  backgroundColor: active ? '#0369a1' : '#1e293b',
                  border: `1px solid ${active ? '#38bdf8' : '#334155'}`,
                  color: active ? '#f0f9ff' : '#cbd5e1',
                  borderRadius: '6px',
                  padding: '4px 9px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {preset.title}
              </button>
            );
          })}
        </div>
      </div>

      {issue ? (
        <div
          role="alert"
          style={{
            backgroundColor: 'rgba(127, 29, 29, 0.35)',
            border: '1px solid #ef4444',
            borderRadius: '7px',
            padding: '7px 10px',
            color: '#fecaca',
            fontSize: '12px',
            ...monoStyle,
          }}
        >
          {formatValidationIssue(issue)}
        </div>
      ) : null}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 1fr)',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <textarea
            value={source}
            onChange={(e) => onSourceChange(e.target.value)}
            spellCheck={false}
            aria-label="Assembly source code"
            rows={11}
            style={{
              ...monoStyle,
              width: '100%',
              resize: 'vertical',
              backgroundColor: '#090d14',
              border: '1px solid #334155',
              borderRadius: '8px',
              padding: '9px 10px',
              color: '#f8fafc',
              fontSize: '12px',
              lineHeight: 1.45,
            }}
          />

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => onAssembleAndLoad(source)}
              style={{
                backgroundColor: '#0f766e',
                border: '1px solid #14b8a6',
                color: '#f8fafc',
                borderRadius: '7px',
                padding: '6px 12px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Assemble &amp; Load
            </button>

            <button
              type="button"
              onClick={onRunProgram}
              style={{
                backgroundColor: '#1d4ed8',
                border: '1px solid #3b82f6',
                color: '#f8fafc',
                borderRadius: '7px',
                padding: '6px 12px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Run Program
            </button>
          </div>
        </div>

        <div
          style={{
            ...monoStyle,
            backgroundColor: '#090d14',
            border: '1px solid #1e293b',
            borderRadius: '8px',
            padding: '8px',
            maxHeight: '235px',
            overflowY: 'auto',
            fontSize: '11px',
          }}
        >
          <div style={{ color: '#64748b', marginBottom: '4px', fontSize: '10px', fontWeight: 700 }}>
            MACHINE CODE LISTING ({assembled ? `${assembled.bytes.length} B` : 'Not Assembled'})
          </div>
          {assembled ? (
            assembled.lines.map((line) => {
              const isCurrentPc = line.address === pc;
              const hexBytes = line.bytes
                .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
                .join(' ');
              return (
                <div
                  key={`${line.address}-${line.lineNumber}`}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '42px 52px minmax(0, 1fr)',
                    gap: '6px',
                    padding: '2px 5px',
                    borderRadius: '4px',
                    backgroundColor: isCurrentPc ? 'rgba(14, 116, 144, 0.35)' : 'transparent',
                    color: isCurrentPc ? '#7dd3fc' : '#cbd5e1',
                  }}
                >
                  <span style={{ color: '#64748b' }}>
                    0x{line.address.toString(16).padStart(2, '0').toUpperCase()}
                  </span>
                  <span style={{ color: '#f59e0b' }}>{hexBytes}</span>
                  <span>{line.sourceText}</span>
                </div>
              );
            })
          ) : (
            <div style={{ color: '#64748b' }}>Assemble code to inspect machine bytes.</div>
          )}
        </div>
      </div>
    </section>
  );
}
