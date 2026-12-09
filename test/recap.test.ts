import { describe, expect, it } from 'vitest';
import { activeTime, aiTime, buildRecap, providerOf } from '../src/core/recap';
import type { UsageEntry, UsageEvent } from '../src/core/types';

const M = 60_000;
const e = (ts: number, sessionId = 's', account?: string): UsageEntry => ({ ts, model: 'claude-opus-5-5', project: 'p', sessionId, input: 100, output: 50, cacheWrite: 0, cacheRead: 0, cost: 0.01, account });
const prompt = (ts: number, sessionId = 's', account?: string): UsageEvent => ({ ts, sessionId, project: 'p', kind: 'prompt', len: 40, account });

describe('Rückblick', () => {
  it('zählt Pausen bis 5 Minuten als aktiv, Einzelmomente als 1 Minute', () => {
    expect(activeTime([0, 2 * M, 4 * M])).toBe(M + 4 * M);
    expect(activeTime([0, 30 * M])).toBe(2 * M);
  });

  it('misst die Arbeitszeit der KI je Prompt und nie über die aktive Zeit', () => {
    const entries = [e(1 * M), e(3 * M), e(20 * M), e(31 * M)];
    const events = [prompt(0), prompt(30 * M)];
    // Prompt 1: 0→1→3 (3 Min.), Pause bis 20 zählt nicht; Prompt 2: 30→31 (1 Min.)
    expect(aiTime(entries, events)).toBe(4 * M);
    const r = buildRecap(entries, events, Date.now(), Date.now());
    expect(r.aiMs).toBeLessThanOrEqual(r.activeMs);
  });

  it('findet Serien, Rekorde und teilt nach Anbieter', () => {
    const day = (d: number) => new Date(2026, 11, d, 10).getTime();
    const entries = [e(day(1)), e(day(2)), e(day(3)), e(day(5), 'c', 'Codex'), e(day(5) + M, 'c', 'Codex')];
    const r = buildRecap(entries, [prompt(day(1)), prompt(day(5) - M, 'c', 'Codex')], day(6), day(6));
    expect(r.streak.longest).toBe(3);
    expect(r.streak.current).toBe(1); // heute noch nichts, gestern aktiv
    expect(r.byProvider.map((p) => p.name).sort()).toEqual(['Claude Code', 'Codex']);
    expect(r.byProvider.find((p) => p.name === 'Codex')!.prompts).toBe(1);
    expect(r.topModel?.model).toBe('claude-opus-5-5');
    expect(providerOf('Arbeit')).toBe('Claude Code');
  });
});
