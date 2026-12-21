# Wireworld Von Neumann CPU — User Manual

Interactive 4-state Wireworld cellular automaton hardware simulator implementing logic gates, combinational/sequential adders, 8-bit clocked registers, an 8-bit ALU (`+`, `-`, `*`, `/`, `AND`, `OR`, `XOR`, `NOT`), an Execution Unit (`EU`), a Bus Interface Unit (`BIU`) with `MAR`/`MDR`, addressable RAM, and a full Von Neumann Fetch–Decode–Execute CPU in TypeScript + Vite + HTML5 Canvas.

---

## Table of Contents

1. [Launching the Application](#1-launching-the-application)
2. [Understanding the Wireworld Cellular Automaton](#2-understanding-the-wireworld-cellular-automaton)
3. [Von Neumann CPU Workbench](#3-von-neumann-cpu-workbench)
4. [CPU Inspector & Editable RAM Hex Dump](#4-cpu-inspector--editable-ram-hex-dump)
5. [Assembly Language Reference & Program Editor](#5-assembly-language-reference--program-editor)
6. [Validation & Error Handling](#6-validation--error-handling)
7. [Component Playground (Gates, Adders & Register)](#7-component-playground-gates-adders--register)
8. [Tests, Coverage & API Documentation](#8-tests-coverage--api-documentation)

---

## 1. Launching the Application

Install dependencies and start the Vite development server inside `wireworld_cpu/`:

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

---

## 2. Understanding the Wireworld Cellular Automaton

Every signal, wire trace, logic gate, register loop, and bus comparator runs inside the standard 4-state Wireworld Moore-neighborhood cellular automaton displayed on the Canvas and in the **Electron Path** legend bar:

| State | Color | Transition Rule on Next Tick |
| :--- | :--- | :--- |
| **0 · Empty** | Obsidian (`#090d14`) | Insulator; remains Empty. |
| **1 · Conductor** | Copper (`#d97724`) | Becomes **Electron Head** iff **1 or 2** of its 8 Moore neighbors are Electron Heads. |
| **2 · Electron Head** | Cyan Glow (`#38bdf8`) | Always transitions into **Electron Tail**. |
| **3 · Electron Tail** | Crimson Glow (`#ef4444`) | Always recovers back to **Conductor**. |

---

## 3. Von Neumann CPU Workbench

By default, the **Von Neumann CPU** tab opens with the **Fibonacci Sequence** preset assembled and loaded into RAM.

![Wireworld CPU running Fibonacci](screenshots/cpu-fibonacci.png)

### Simulation Toolbar

- **Play / Pause**: Continuously steps the visual Wireworld CA floorplan at the selected rate.
- **Step Tick**: Advances the Wireworld cellular automaton by `1` generation tick (disabled during playback).
- **Step Instruction**: Executes one complete **Fetch → Decode → Execute** CPU instruction cycle (`PC` → `MAR` → `RAM` → `MDR` → `CIR` → `EU`/`BIU`), updating registers, flags, and RAM.
- **Speed (`1–30 Hz`)**: Adjusts continuous Canvas playback speed.
- **Reset**: Reloads the current assembly source into RAM, resets `PC`, `CIR`, `AC`, `MAR`, `MDR`, `R0–R3`, and restores the Wireworld CA grid.
- **Status Pills**: Displays live CA `Tick`, executed `Cycle` count, current `PC` (`0x..`), and execution phase (`IDLE`, `FETCH`, `DECODE`, `EXECUTE`, or `HALTED`).

### Interactive HTML5 Canvas & Zoom Shortcuts

- **Pan & Zoom**: Drag anywhere on the canvas to pan; scroll the mouse wheel to zoom smoothly around the cursor.
- **Canvas HUD Controls**: `+`, `−`, `Fit (%)` (also triggered by double-clicking the canvas), **Regions** toggle, and **Probes** toggle (when inspecting probed circuits).
- **Hover Telemetry**: Bottom-left bar prints live grid dimensions, active cell counts, and hovered `(x, y)` state.
- **Zoom-to-Module Shortcuts**: Click **`Full CPU`**, **`ALU`**, **`RAM`**, **`BIU`**, **`EU`**, or **`REGISTERS`** in the legend bar to frame any architectural subsystem directly on the Canvas.

---

## 4. CPU Inspector & Editable RAM Hex Dump

![CPU Inspector zoomed to ALU](screenshots/cpu-ram-inspector.png)

The right-hand **Von Neumann CPU Inspector** provides full live observability:

1. **Architectural Registers**: `PC` (Program Counter), `CIR` (Current Instruction Register with decoded mnemonic), `AC` (Accumulator), `MAR` (Memory Address Register), and `MDR` (Memory Data Register) in both hex and decimal.
2. **General-Purpose Registers (`R0–R3`)**: Live 8-bit values stored in `WireworldRegister8` electron loops.
3. **ALU Flags**: `Z` (Zero), `C` (Carry / Borrow-not), `N` (Sign/Negative), `V` (Signed/Multiplication Overflow), and `DZ` (Divide-by-Zero trap).
4. **BIU Bus Transfer**: Live bus transaction indicator (`READ` / `WRITE` / `IDLE`), target address, byte transferred, and `ADDR MATCH ✓` status verified via Wireworld `XOR8 + ZeroDetector8`.
5. **Editable RAM Hex Dump**:
   - Click any byte cell in the hex matrix to populate the **Address** and **Value** fields, then modify and click **Write RAM** (accepts decimal, `0x` hex, or `0b` binary).
   - The active `PC` byte is outlined in cyan; the most recent `MAR` address is outlined in amber.

---

## 5. Assembly Language Reference & Program Editor

Use the **Assembly Program Editor** below the canvas to edit programs, launch presets, view the `PC`-highlighted machine code listing, or execute scripts to completion via **Run Program**.

### Built-in Demo Presets

- **Add & Store**: Loads `19` and `23`, computes `ADD R0, R1`, and stores `42` (`0x2A`) to `RAM[32]`.
- **Multiply & Divide**: Computes `6 * 7 = 42` (`RAM[32]`) and `42 / 5 = 8` (`RAM[33]`) using Wireworld `MUL` and `DIV`.
- **Fibonacci Sequence**: Loops `N = 4` iterations with `MOV`, `ADD`, `SUB`, `JZ`, and `JMP`, halting with `R0 = 3`, `R1 = 5`, and `RAM[42] = 0x03`.

### Supported Instructions & Syntax

Instructions are encoded as aligned 2-byte words (`[opcodeByte, operandByte]`). Comments start with `;` or `#`. Labels end with `:` (e.g., `loop:`). Immediate and address operands accept decimal (`42`), hex (`0x2A`), or binary (`0b00101010`).

| Instruction | Operands | Description |
| :--- | :--- | :--- |
| `NOP` | — | No operation; advances `PC += 2`. |
| `LOAD R, imm` / `MOV R, imm` | `R0..R3`, `0..255` | Loads immediate byte into register `R` and `AC`. |
| `MOV R, [addr]` | `R0..R3`, `[0..size-1]` | Reads `RAM[addr]` via `BIU` (`MAR`/`MDR`) into `R` and `AC`. |
| `MOV [addr], R` | `[0..size-1]`, `R0..R3` | Writes register `R` via `BIU` (`MAR`/`MDR`) into `RAM[addr]`. |
| `MOV Rd, Rs` | `R0..R3`, `R0..R3` | Copies `Rs` into `Rd` and `AC`. |
| `ADD Rd, Rs` | `R0..R3`, `R0..R3` | `Rd ← Rd + Rs` in Wireworld `adder8`; updates `Z, C, N, V`. |
| `SUB Rd, Rs` | `R0..R3`, `R0..R3` | `Rd ← Rd - Rs` in Wireworld `subtractor8`; updates `Z, C, N, V`. |
| `MUL Rd, Rs` | `R0..R3`, `R0..R3` | `Rd ← (Rd * Rs) & 0xFF` in Wireworld shift-add ALU; updates `Z, V`. |
| `DIV Rd, Rs` | `R0..R3`, `R0..R3` | `Rd ← floor(Rd / Rs)` in Wireworld restoring divider; traps `DZ` if `Rs = 0`. |
| `AND` / `OR` / `XOR` `Rd, Rs` | `R0..R3`, `R0..R3` | Bitwise logic in 8-bit Wireworld gate arrays; updates `Z, N`. |
| `NOT Rd` | `R0..R3` | Bitwise complement (`~Rd`) clocked via Wireworld `NOT8`; updates `Z, N`. |
| `JMP target` | `label` or `addr` | Unconditional branch `PC ← target`. |
| `JZ target` | `label` or `addr` | Branch `PC ← target` when ALU Zero flag `Z = 1`. |
| `HLT` | — | Halts CPU execution cleanly. |

---

## 6. Validation & Error Handling

![Assembler inline error banner](screenshots/assembler-errors.png)

All user inputs and runtime edge cases fail gracefully with non-crashing inline `role="alert"` diagnostics without resetting valid simulation state:

- **`[EMPTY_ASM]` / `[MALFORMED_ASM]`**: Empty source, undefined/duplicate labels, wrong operand counts, or invalid literals report exact 1-based line numbers.
- **`[INVALID_OPCODE]`**: Unknown mnemonics (e.g., `FOOBAR`) surface inline in the editor banner.
- **`[OUT_OF_BOUNDS_RAM]` / `[INVALID_BYTE]`**: Out-of-range RAM edits or non-byte values report inline right above the RAM hex dump.
- **`[DIVIDE_BY_ZERO]`**: Executing `DIV` with divisor `0` sets the `DZ` flag, halts the CPU safely, and alerts the user.

---

## 7. Component Playground (Gates, Adders & Register)

![Component Playground inspecting Full-Adder](screenshots/component-playground.png)

Switch to the **Component Playground** tab in the top navigation bar to inspect isolated Wireworld hardware blocks:

1. Choose a component: **NOT Gate**, **AND Gate**, **OR Gate**, **XOR Gate**, **Half-Adder**, **Full-Adder**, **8-bit Ripple-Carry Adder**, or **8-bit Clocked Register**.
2. Configure stimulus inputs (`A`, `B`, `CIN`, `DATA`, `WE`, `RE` — plus decimal/`0x` byte fields for 8-bit circuits).
3. Step tick-by-tick (**Step Tick** / **Play**) to watch electron waves travel across diodes, crossovers, and serpentine delays, or click **Run to Output** to advance directly to the circuit's synchronized `latencyTicks` and read live probe outputs (`SUM`, `COUT`, `S`, `OUT`).

---

## 8. Tests, Coverage & API Documentation

Run the automated test suite, V8 coverage audit, production Vite bundle, and TypeDoc reference from `wireworld_cpu/`:

```bash
npm run coverage   # Runs Vitest suite and generates docs/coverage/
npm run build      # Runs strict tsc --noEmit && vite build
npm run docs       # Generates TypeDoc HTML documentation in docs/api/
```
