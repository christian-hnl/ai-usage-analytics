import { describe, expect, it } from 'vitest';
import { normalizeServerUrl } from '../src/core/server-url';
import { explainNetError } from '../src/core/net-error';

describe('normalizeServerUrl', () => {
  it('entfernt Slash und Pfad, ergänzt https', () => {
    expect(normalizeServerUrl('https://ai.example.com/')).toBe('https://ai.example.com');
    expect(normalizeServerUrl('  ai.example.com/web ')).toBe('https://ai.example.com');
    expect(normalizeServerUrl('http://localhost:8080/')).toBe('http://localhost:8080');
  });
  it('lehnt http und Unsinn ab', () => {
    expect(() => normalizeServerUrl('http://ai.example.com')).toThrow(/https/);
    expect(() => normalizeServerUrl('')).toThrow(/Adresse/);
    expect(() => normalizeServerUrl('https://')).toThrow(/gültige/);
  });
});

describe('explainNetError', () => {
  const nodeErr = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code, message: code } });
  it('übersetzt typische Ursachen', () => {
    expect(explainNetError(nodeErr('ENOTFOUND'), 'ai.example.com')).toMatch(/nicht gefunden/);
    expect(explainNetError(nodeErr('UNABLE_TO_VERIFY_LEAF_SIGNATURE'), 'ai.example.com')).toMatch(/Zertifikat/);
    expect(explainNetError(new Error('net::ERR_CONNECTION_REFUSED'), 'ai.example.com')).toMatch(/lehnt/);
    expect(explainNetError(nodeErr('ECONNRESET'), 'ai.example.com')).toMatch(/nicht erreichbar \(ECONNRESET\)/);
  });
});
