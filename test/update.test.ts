import { describe, expect, it } from 'vitest';
import { compareVersions, pickMacPackage, pickRelease } from '../src/core/update';

describe('Updates', () => {
  it('vergleicht Versionen numerisch', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0);
    expect(compareVersions('1.2.3-beta', '1.2.3')).toBe(-1);
    expect(compareVersions('0.5.0', '0.6.0')).toBe(-1);
  });

  const rel = {
    tag_name: 'v0.6.0', html_url: 'https://example.test/rel',
    assets: [
      { name: 'ai-usage-analytics-0.6.0-universal.dmg', browser_download_url: 'https://example.test/a.dmg' },
      { name: 'ai-usage-analytics-Setup-0.6.0.exe', browser_download_url: 'https://example.test/a.exe' },
      { name: 'latest.yml', browser_download_url: 'https://example.test/latest.yml' },
    ],
  };

  it('nimmt den passenden Download je System', () => {
    expect(pickRelease(rel, '0.5.0', 'darwin')).toEqual({ version: '0.6.0', url: 'https://example.test/a.dmg' });
    expect(pickRelease(rel, '0.5.0', 'win32')?.url).toBe('https://example.test/a.exe');
    expect(pickRelease(rel, '0.5.0', 'linux')?.url).toBe('https://example.test/rel');
  });

  it('meldet nichts bei gleicher oder älterer Version, Entwürfen und Vorabversionen', () => {
    expect(pickRelease(rel, '0.6.0', 'darwin')).toBeNull();
    expect(pickRelease(rel, '0.7.0', 'darwin')).toBeNull();
    expect(pickRelease({ ...rel, prerelease: true }, '0.5.0', 'darwin')).toBeNull();
  });

  it('findet das Mac-ZIP nur mit Prüfsumme aus dem GitHub-Release', () => {
    const sha = 'a'.repeat(64);
    const mac = {
      tag_name: 'v0.8.0', html_url: 'https://github.com/o/r/releases/tag/v0.8.0',
      assets: [
        { name: 'ai-usage-analytics-0.8.0-universal.dmg', browser_download_url: 'https://github.com/o/r/a.dmg', digest: `sha256:${'b'.repeat(64)}`, size: 5 },
        { name: 'ai-usage-analytics-0.8.0-mac.zip', browser_download_url: 'https://github.com/o/r/a-mac.zip', digest: `sha256:${sha}`, size: 42 },
      ],
    };
    expect(pickMacPackage(mac, '0.7.0')).toEqual({ version: '0.8.0', url: 'https://github.com/o/r/a-mac.zip', sha256: sha, size: 42 });
    expect(pickMacPackage(mac, '0.8.0')).toBeNull();
    const noDigest = { ...mac, assets: [{ ...mac.assets[1]!, digest: null }] };
    expect(pickMacPackage(noDigest, '0.7.0')).toBeNull();
    const elsewhere = { ...mac, assets: [{ ...mac.assets[1]!, browser_download_url: 'https://evil.test/a-mac.zip' }] };
    expect(pickMacPackage(elsewhere, '0.7.0')).toBeNull();
  });
});
