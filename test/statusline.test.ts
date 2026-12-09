import { execSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { connect, disconnect, initStatusline, isConnected, readLimits } from '../electron/statusline';
import type { Account } from '../src/core/types';

describe('Abo-Limits über die Statuszeile', () => {
  it.skipIf(process.platform === 'win32')('verbindet, speichert Limits, behält die alte Statuszeile und stellt sie wieder her', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ut-sl-'));
    const cfg = path.join(tmp, 'claude');
    await fs.mkdir(cfg);
    const old = { type: 'command', command: 'cat >/dev/null; echo vorher', padding: 1 };
    await fs.writeFile(path.join(cfg, 'settings.json'), JSON.stringify({ model: 'opus', statusLine: old }));
    initStatusline(path.join(tmp, 'app'), process.execPath);
    const a: Account = { id: 'privat', name: 'Privat', configDir: cfg, local: true, subscription: true, api: false };

    expect(await isConnected(a)).toBe(false);
    expect((await readLimits(a)).error).toMatch(/Noch nicht verbunden|nicht mit Claude Code verbunden/);
    await connect(a);
    expect(await isConnected(a)).toBe(true);
    const s = JSON.parse(await fs.readFile(path.join(cfg, 'settings.json'), 'utf8'));
    expect(s.model).toBe('opus');
    expect(s.statusLine.padding).toBe(1);
    expect((await readLimits(a)).error).toMatch(/nächsten Antwort/);

    // So ruft Claude Code die Statuszeile auf
    const now = Date.now();
    const input = JSON.stringify({ model: { display_name: 'Opus' }, rate_limits: { five_hour: { used_percentage: 23.5, resets_at: Math.round(now / 1000) + 3600 }, seven_day: { used_percentage: 41.2, resets_at: Math.round(now / 1000) + 86400 } } });
    const out = execSync(s.statusLine.command, { input, encoding: 'utf8', shell: '/bin/sh' });
    expect(out.trim()).toBe('vorher');
    const l = await readLimits(a);
    expect(l.error).toBeNull();
    expect(l.fiveHour?.pct).toBe(23.5);
    expect(l.sevenDay?.pct).toBe(41.2);

    // zweimal verbinden darf die gemerkte Statuszeile nicht überschreiben
    await connect(a);
    await disconnect(a);
    const back = JSON.parse(await fs.readFile(path.join(cfg, 'settings.json'), 'utf8'));
    expect(back.statusLine).toEqual(old);
    expect(await isConnected(a)).toBe(false);
  });

  it.skipIf(process.platform === 'win32')('zeigt ohne frühere Statuszeile die Limits selbst an', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ut-sl-'));
    const cfg = path.join(tmp, 'leer');
    initStatusline(path.join(tmp, 'app'), process.execPath);
    const a: Account = { id: 'x y', name: 'X', configDir: cfg, local: true, subscription: true, api: false };
    await connect(a);
    const s = JSON.parse(await fs.readFile(path.join(cfg, 'settings.json'), 'utf8'));
    const out = execSync(s.statusLine.command, { input: JSON.stringify({ model: { display_name: 'Sonnet' }, rate_limits: { five_hour: { used_percentage: 7 } } }), encoding: 'utf8', shell: '/bin/sh' });
    expect(out).toBe('Sonnet · 5h 7 %');
    await disconnect(a);
    expect(JSON.parse(await fs.readFile(path.join(cfg, 'settings.json'), 'utf8')).statusLine).toBeUndefined();
  });
});
