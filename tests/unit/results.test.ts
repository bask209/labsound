import { describe, expect, it } from 'vitest';
import { parseImport, exportPayload } from '../../src/lib/state/results';

const good = { id: 'abc', config: { id: 'abc' }, status: 'completed', n: 16, correct: 12, pValue: 0.0384 };
describe('results import validation', () => {
  it('round-trips an export', () => { expect(parseImport(exportPayload([good]))).toEqual([good]); });
  it('rejects foreign, malformed or malicious payloads', () => {
    expect(parseImport('not json')).toBeNull();
    expect(parseImport(JSON.stringify({ results: [good] }))).toBeNull();
    expect(parseImport(JSON.stringify({ format: 'labsound.results', schema: 2, results: [good] }))).toBeNull();
    expect(parseImport(exportPayload([{ ...good, correct: 17 }]))).toBeNull();
    expect(parseImport(exportPayload([{ ...good, pValue: 3 }]))).toBeNull();
    expect(parseImport(exportPayload([{ ...good, status: '<img src=x onerror=alert(1)>' }]))).toBeNull();
    expect(parseImport(exportPayload([{ ...good, id: 'x'.repeat(200) }]))).toBeNull();
  });
});
