import { describe, expect, it } from 'vitest';
import { getAppMetadata } from '../../src/services/appMetadata.ts';

describe('services/appMetadata', () => {
  it('returns valid metadata', () => {
    const meta = getAppMetadata();
    expect(meta.name).toContain('Wireworld');
    expect(meta.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
