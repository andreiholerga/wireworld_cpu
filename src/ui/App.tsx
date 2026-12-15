import { getAppMetadata } from '../services/index.ts';

/**
 * Layer 3 — Root Presentation Component.
 */
export function App() {
  const meta = getAppMetadata();
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem' }}>
      <h1>{meta.name}</h1>
      <p>Version {meta.version} — Wireworld cellular automaton scaffold ready.</p>
    </main>
  );
}
