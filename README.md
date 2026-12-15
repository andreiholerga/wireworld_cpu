# Wireworld Von Neumann CPU

A programmable 8-bit **Von Neumann architecture computer** (logic gates, half/full adders, 8-bit registers, `+`/`-`/`*`/`/` ALU, Execution Unit, RAM, and Bus Interface Unit) compiled programmatically into the Turing-complete **Wireworld** cellular automaton, with a real-time interactive Canvas visualizer.

## Architecture (3-Tier Layered)

```text
src/
├── core/        # Layer 1: Wireworld 4-state CA engine, grid, circuit builder
├── components/  # Layer 1b: Compiled Wireworld gates, adders, registers, ALU, EU, RAM, BIU, CPU
├── services/    # Layer 2: Validation, mini-assembler, simulation orchestrator
└── ui/          # Layer 3: Thin React + HTML5 Canvas visualizer & CPU inspector
tests/           # Vitest unit & CA-level integration tests (>=99% coverage enforced)
docs/            # Auto-generated TypeDoc API docs & Vitest coverage reports
```

## Prerequisites

- **Node.js** `>= 20` and **npm** `>= 10`

## Installation & Quick Start

```bash
git clone <your-repo-url>
cd wireworld_cpu
npm install
npm run dev
```

### Build, Test, Coverage & Docs

```bash
npm run build      # TypeScript check + production bundle
npm test           # Run unit & CA simulation tests
npm run coverage   # Enforces >=99% coverage and generates docs/coverage/index.html
npm run docs       # Generates TypeDoc API reference in docs/api/index.html
```
