# Wireworld Von Neumann CPU

A programmable 8-bit **Von Neumann architecture computer** built genuinely inside the 4-state **Wireworld** cellular automaton (`Empty`, `Conductor`, `ElectronHead`, `ElectronTail`), implemented in strict 3-tier TypeScript + Vite + React + HTML5 Canvas.

Every digital hardware subsystem—logic gates (`NOT`, `OR`, `AND`, `XOR`), combinational/ripple adders, clocked 8-bit electron-loop registers, `+`/`-`/`*`/`/` ALU, bitwise logic unit, `ExecutionUnit`, `RamBank`, `BusInterfaceUnit` (`MAR`, `MDR`), and full Von Neumann CPU (`PC`, `CIR`, `AC`, `R0–R3`, Fetch–Decode–Execute cycle)—runs directly on Wireworld transition rules.

![Wireworld Von Neumann CPU running Fibonacci](docs/screenshots/cpu-fibonacci.png)

---

## Architecture (3-Tier Layered)

```text
wireworld_cpu/
├── src/
│   ├── core/                     # Layer 1: Wireworld 4-state CA engine & layout core
│   │   ├── cellState.ts          # 4 Wireworld cell states & validation
│   │   ├── grid.ts               # Immutable/mutable 2D Uint8Array grids
│   │   ├── simulator.ts          # Active-frontier CA stepper & WireworldSimulator
│   │   ├── pattern.ts            # ASCII & RLE pattern parsers/serializers
│   │   └── circuitBuilder.ts     # Programmatic planar stamping, routing & probes
│   ├── components/               # Layer 1b: Compiled Wireworld hardware circuits
│   │   ├── gates.ts              # Clock generator, diodes, NOT, OR, AND, XOR gates
│   │   ├── adders.ts             # Planar crossover, Half-Adder, Full-Adder, 8-bit +/-
│   │   ├── register.ts           # 1-bit & 8-bit clocked electron-loop registers
│   │   ├── alu.ts                # 8-bit Multiplier (*), Divider (/), ZeroDetector8
│   │   ├── eu.ts                 # 8-bit Logic (AND/OR/XOR/NOT), ALU flags & EU
│   │   ├── memory.ts             # Addressable RamBank & BIU (MAR, MDR, MOV)
│   │   └── cpu.ts                # Full Von Neumann CPU & architectural floorplan
│   ├── services/                 # Layer 2: Validation, Assembler & Orchestration
│   │   ├── assembler.ts          # Two-pass assembler, labels, hex/bin & presets
│   │   ├── validation.ts         # Structured non-crashing error classifiers
│   │   ├── simulatorService.ts   # Workbench controller coordinating CPU & CA
│   │   └── playgroundService.ts  # Isolated gate/adder/register playground builder
│   └── ui/                       # Layer 3: Thin React + HTML5 Canvas presentation
│       ├── App.tsx               # Tabbed workspace (CPU & Component Playground)
│       ├── CanvasGridRenderer.tsx# HiDPI pan/zoom/glow Canvas & probe overlays
│       ├── SimulationToolbar.tsx # Play/Pause, Step Tick/Instruction, Speed, Reset
│       ├── ElectronLegend.tsx    # Live 4-state rules legend & ALU/RAM/BIU/EU zoom
│       ├── CpuInspector.tsx      # Registers, flags, BIU state & editable RAM dump
│       ├── AssemblyEditor.tsx    # Code editor, presets, listing & error banner
│       └── ComponentPlayground.tsx # Interactive hardware building block inspector
├── tests/                        # Vitest unit & Wireworld CA integration tests
└── docs/
    ├── USER_MANUAL.md            # Illustrated end-user walkthrough & ISA guide
    ├── screenshots/              # Verified high-DPI UI captures
    ├── coverage/                 # Vitest V8 HTML coverage report
    └── api/                      # TypeDoc generated API documentation
```

---

## Prerequisites

- **Node.js** `>= 20` (tested on Node `v26.10.0`)
- **npm** `>= 10`

---

## Quick Start (Copy-Pasteable)

```bash
git clone https://github.com/andreiholerga/wireworld_cpu.git
cd wireworld_cpu
npm install
npm run dev
```

Open the local development server URL shown by Vite (default `http://localhost:5173`).

---

## Clean-Room Reproducibility: Build, Test, Coverage & Docs

Run the full verification pipeline from the repository root (`wireworld_cpu/`):

```bash
npm install && npm run coverage && npm run build && npm run docs
```

Individual commands:

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start interactive Vite development server |
| `npm test` | Run all Vitest unit and CA simulation tests |
| `npm run coverage` | Enforce `>=99%` thresholds and write `docs/coverage/index.html` |
| `npm run build` | Run strict `tsc --noEmit` and build production bundle in `dist/` |
| `npm run docs` | Generate TypeDoc HTML API reference in `docs/api/index.html` |
| `npm run preview` | Preview the production `dist/` bundle locally |

---

## Key Features

- **Genuine Wireworld Cellular Automaton Hardware**: No behavioral shortcuts—arithmetic, bitwise logic, address decoding (`XOR8` + `ZeroDetector8`), register storage loops, and bus transfers simulate actual electron pulses across copper conductors and diodes.
- **Complete 16-Opcode Von Neumann ISA**: Supports `NOP`, `LOAD`, `MOV` (immediate, `[addr]`, register-to-register), `ADD`, `SUB`, `MUL`, `DIV`, `AND`, `OR`, `XOR`, `NOT`, `JMP`, `JZ`, and `HLT` via Fetch → Decode → Execute cycles.
- **Built-in Verified Demo Programs**: Includes one-click presets for **Add & Store**, **Multiply & Divide**, and **Fibonacci Sequence** (`F(4)=3, F(5)=5`).
- **Component Playground**: Inspect Wireworld `NOT`, `AND`, `OR`, `XOR` gates, Half-Adder, Full-Adder, 8-bit Ripple-Carry Adder, and 8-bit Clocked Register in isolation with live signal probes.
- **Non-Crashing Validation**: Line-specific diagnostics (`[EMPTY_ASM]`, `[MALFORMED_ASM]`, `[INVALID_OPCODE]`, `[OUT_OF_BOUNDS_RAM]`, `[INVALID_BYTE]`, `[DIVIDE_BY_ZERO]`) render cleanly in inline banners.

---

## Documentation & Quality Audit

- **User Manual**: [docs/USER_MANUAL.md](docs/USER_MANUAL.md)
- **API Reference**: Open `docs/api/index.html` after `npm run docs` (0 TypeDoc errors/warnings)
- **Coverage Report**: Open `docs/coverage/index.html` — verified **16/16 test files (63/63 tests)** with **100% Statements, 100% Branches, 100% Functions, 100% Lines** across `src/core/`, `src/components/`, and `src/services/`.
