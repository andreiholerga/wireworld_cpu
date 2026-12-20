import { type CSSProperties, type FormEvent, useState } from 'react';
import type { CpuSnapshot } from '../components/index.ts';

/**
 * Props for {@link CpuInspector}.
 */
export interface CpuInspectorProps {
  /** Live Von Neumann CPU register, ALU flag, and bus telemetry snapshot. */
  readonly cpu: CpuSnapshot;
  /** Non-destructive snapshot of RAM bytes (`0..ramSize - 1`). */
  readonly ram: Uint8Array;
  /** Callback to validate and patch a byte in RAM from string/hex/decimal inputs. */
  readonly onPatchRamByte: (addressInput: string, valueInput: string) => void;
  /** Optional inline RAM validation diagnostic (e.g. `OUT_OF_BOUNDS_RAM` or `INVALID_BYTE`). */
  readonly ramError?: string | null;
}

const panelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  backgroundColor: '#111827',
  border: '1px solid #1f2937',
  borderRadius: '10px',
  padding: '12px 14px',
  color: '#e5e7eb',
};

const sectionTitleStyle: CSSProperties = {
  margin: '0 0 6px',
  fontSize: '12px',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  color: '#94a3b8',
};

const monoStyle: CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
};

function toHex(value: number): string {
  return `0x${value.toString(16).padStart(2, '0').toUpperCase()}`;
}

function toHexRaw(value: number): string {
  return value.toString(16).padStart(2, '0').toUpperCase();
}

/**
 * Live Von Neumann architectural inspector displaying `PC`, `CIR`, `AC`, `MAR`, `MDR`,
 * `R0–R3`, ALU flags (`Z`, `C`, `N`, `V`, `DZ`), BIU bus transfer indicator, and an editable
 * RAM hexadecimal dump.
 */
export function CpuInspector({ cpu, ram, onPatchRamByte, ramError = null }: CpuInspectorProps) {
  const [editAddr, setEditAddr] = useState('0x20');
  const [editVal, setEditVal] = useState('0x00');

  const handlePatchSubmit = (event: FormEvent): void => {
    event.preventDefault();
    onPatchRamByte(editAddr, editVal);
  };

  const specialRegs: ReadonlyArray<{ readonly label: string; readonly value: number; readonly hint?: string }> = [
    { label: 'PC', value: cpu.pc },
    {
      label: 'CIR',
      value: cpu.cir,
      hint: cpu.lastInstruction ? cpu.lastInstruction.mnemonic : '—',
    },
    { label: 'AC', value: cpu.ac },
    { label: 'MAR', value: cpu.mar },
    { label: 'MDR', value: cpu.mdr },
  ];

  const flagEntries: ReadonlyArray<{ readonly key: string; readonly active: boolean; readonly danger?: boolean }> = [
    { key: 'Z', active: cpu.flags.zero },
    { key: 'C', active: cpu.flags.carry },
    { key: 'N', active: cpu.flags.negative },
    { key: 'V', active: cpu.flags.overflow },
    { key: 'DZ', active: cpu.flags.divideByZero, danger: true },
  ];

  const busColor =
    cpu.busTransfer.direction === 'READ'
      ? '#38bdf8'
      : cpu.busTransfer.direction === 'WRITE'
        ? '#f59e0b'
        : '#64748b';

  const colsPerRow = 8;
  const rows: number[] = [];
  for (let base = 0; base < ram.length; base += colsPerRow) {
    rows.push(base);
  }

  return (
    <aside aria-label="Von Neumann CPU Inspector" style={panelStyle}>
      <div>
        <h2 style={sectionTitleStyle}>Architectural Registers</h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))',
            gap: '6px',
          }}
        >
          {specialRegs.map((reg) => (
            <div key={reg.label} style={regCardStyle}>
              <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600 }}>{reg.label}</div>
              <div style={{ ...monoStyle, fontSize: '14px', fontWeight: 700, color: '#f8fafc' }}>
                {toHex(reg.value)}
              </div>
              <div style={{ ...monoStyle, fontSize: '10px', color: '#64748b' }}>
                dec {reg.value}
                {reg.hint ? ` · ${reg.hint}` : ''}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <h2 style={sectionTitleStyle}>General-Purpose Registers (R0–R3)</h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: '6px',
          }}
        >
          {cpu.registers.map((val, idx) => (
            <div key={`R${idx}`} style={regCardStyle}>
              <div style={{ fontSize: '11px', color: '#38bdf8', fontWeight: 600 }}>R{idx}</div>
              <div style={{ ...monoStyle, fontSize: '14px', fontWeight: 700, color: '#f8fafc' }}>
                {toHex(val)}
              </div>
              <div style={{ ...monoStyle, fontSize: '10px', color: '#64748b' }}>dec {val}</div>
            </div>
          ))}
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '10px',
        }}
      >
        <div>
          <h2 style={sectionTitleStyle}>ALU Flags</h2>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {flagEntries.map((flag) => (
              <span
                key={flag.key}
                style={{
                  ...monoStyle,
                  padding: '4px 8px',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontWeight: 700,
                  border: '1px solid',
                  borderColor: flag.active ? (flag.danger ? '#ef4444' : '#38bdf8') : '#334155',
                  backgroundColor: flag.active
                    ? flag.danger
                      ? 'rgba(127, 29, 29, 0.45)'
                      : 'rgba(14, 116, 144, 0.4)'
                    : '#0f172a',
                  color: flag.active ? (flag.danger ? '#fecaca' : '#e0f2fe') : '#64748b',
                }}
              >
                {flag.key}={flag.active ? '1' : '0'}
              </span>
            ))}
          </div>
        </div>

        <div>
          <h2 style={sectionTitleStyle}>BIU Bus Transfer</h2>
          <div
            style={{
              ...monoStyle,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
              backgroundColor: '#0f172a',
              border: `1px solid ${busColor}`,
              borderRadius: '7px',
              padding: '5px 9px',
              fontSize: '11px',
            }}
          >
            <span style={{ color: busColor, fontWeight: 700 }}>{cpu.busTransfer.direction}</span>
            <span>@{toHex(cpu.busTransfer.address)}</span>
            <span>val={toHex(cpu.busTransfer.value)}</span>
            <span style={{ color: '#94a3b8' }}>
              {cpu.busTransfer.addressMatched ? 'ADDR MATCH ✓' : 'IDLE'}
            </span>
          </div>
        </div>
      </div>

      <div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            marginBottom: '6px',
          }}
        >
          <h2 style={{ ...sectionTitleStyle, margin: 0 }}>RAM Hex Dump ({ram.length} B)</h2>
          <form onSubmit={handlePatchSubmit} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <input
              type="text"
              value={editAddr}
              onChange={(e) => setEditAddr(e.target.value)}
              aria-label="RAM patch address"
              placeholder="0x20"
              style={inputStyle}
            />
            <input
              type="text"
              value={editVal}
              onChange={(e) => setEditVal(e.target.value)}
              aria-label="RAM patch value"
              placeholder="0x00"
              style={inputStyle}
            />
            <button type="submit" style={patchButtonStyle}>
              Write RAM
            </button>
          </form>
        </div>

        {ramError ? (
          <div
            role="alert"
            style={{
              ...monoStyle,
              backgroundColor: 'rgba(127, 29, 29, 0.35)',
              border: '1px solid #ef4444',
              borderRadius: '6px',
              padding: '5px 8px',
              marginBottom: '6px',
              color: '#fecaca',
              fontSize: '11px',
            }}
          >
            {ramError}
          </div>
        ) : null}

        <div
          style={{
            ...monoStyle,
            maxHeight: '220px',
            overflowY: 'auto',
            backgroundColor: '#090d14',
            border: '1px solid #1e293b',
            borderRadius: '8px',
            padding: '8px',
            fontSize: '11px',
            lineHeight: 1.5,
          }}
        >
          {rows.map((base) => (
            <div key={base} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <span style={{ color: '#64748b', minWidth: '34px' }}>{toHex(base)}</span>
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colsPerRow}, 1fr)`, gap: '4px', flex: 1 }}>
                {Array.from({ length: Math.min(colsPerRow, ram.length - base) }, (_, col) => {
                  const addr = base + col;
                  const byte = ram[addr] ?? 0;
                  const isPc = addr === cpu.pc;
                  const isMar = addr === cpu.mar && cpu.busTransfer.direction !== 'IDLE';
                  return (
                    <button
                      key={addr}
                      type="button"
                      onClick={() => {
                        setEditAddr(toHex(addr));
                        setEditVal(toHex(byte));
                      }}
                      title={`RAM[${addr}] = ${byte} (${toHex(byte)}) — click to edit`}
                      style={{
                        ...monoStyle,
                        padding: '1px 3px',
                        borderRadius: '4px',
                        border: isPc
                          ? '1px solid #38bdf8'
                          : isMar
                            ? '1px solid #f59e0b'
                            : '1px solid transparent',
                        backgroundColor: isPc
                          ? 'rgba(56, 189, 248, 0.2)'
                          : byte !== 0
                            ? 'rgba(30, 41, 59, 0.7)'
                            : 'transparent',
                        color: isPc ? '#7dd3fc' : byte !== 0 ? '#f8fafc' : '#475569',
                        fontSize: '11px',
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      {toHexRaw(byte)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}

const regCardStyle: CSSProperties = {
  backgroundColor: '#0f172a',
  border: '1px solid #1e293b',
  borderRadius: '7px',
  padding: '6px 8px',
};

const inputStyle: CSSProperties = {
  width: '62px',
  backgroundColor: '#0f172a',
  border: '1px solid #334155',
  borderRadius: '6px',
  padding: '3px 6px',
  color: '#f8fafc',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: '11px',
};

const patchButtonStyle: CSSProperties = {
  backgroundColor: '#1e293b',
  border: '1px solid #475569',
  borderRadius: '6px',
  padding: '3px 8px',
  color: '#e2e8f0',
  fontSize: '11px',
  fontWeight: 600,
  cursor: 'pointer',
};
