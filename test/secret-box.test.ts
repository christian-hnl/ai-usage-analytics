import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isSealed, open, seal } from '../src/core/secret-box';

describe('Ersatz-Verschlüsselung für Schlüssel', () => {
  const key = randomBytes(32);
  it('ver- und entschlüsselt', () => {
    const box = seal('geheimer-token', key);
    expect(isSealed(box)).toBe(true);
    expect(box.toString('utf8')).not.toContain('geheimer-token');
    expect(open(box, key)).toBe('geheimer-token');
  });
  it('lehnt falschen Schlüssel und Manipulation ab', () => {
    const box = seal('x', key);
    expect(() => open(box, randomBytes(32))).toThrow();
    box[box.length - 1] ^= 1;
    expect(() => open(box, key)).toThrow();
  });
  it('erkennt Keychain-Daten nicht als eigenes Format', () => {
    expect(isSealed(Buffer.from('v10somethingelse-longer-than-32-bytes....'))).toBe(false);
  });
});
