import { describe, expect, it } from 'vitest';
import { blocks, buildApiSnapshot, buildSnapshot, byDay, sessions } from '../src/core/aggregate';
import { demoEntries } from '../src/core/demo';
import { formatMoney, formatTokens } from '../src/core/format';
import { parseLine, projectFromDir } from '../src/core/parser';
import { costFor, familyOf, prettyModel, priceFor } from '../src/core/pricing';
import type { UsageEntry } from '../src/core/types';

const line = (o: object) => JSON.stringify(o);
const sample = {
  type: 'assistant',
  timestamp: '2026-12-08T10:00:00.000Z',
  sessionId: 's1',
  requestId: 'req_1',
  cwd: '/Users/anna/code/shop',
  message: {
    id: 'msg_1',
    model: 'claude-opus-5-5',
    usage: { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 2000, cache_read_input_tokens: 10000 },
  },
};

describe('parser', () => {
  it('liest eine Assistant-Zeile und berechnet Kosten', () => {
    const e = parseLine(line(sample), 'x', new Set())!;
    expect(e.project).toBe('shop');
    expect(e.model).toBe('claude-opus-5-5');
    // 1000*4 + 500*20 + 2000*5 + 10000*0.2 = 4000+10000+10000+2000 = 26000 / 1e6
    expect(e.cost).toBeCloseTo(0.026, 6);
  });

  it('zählt gestreamte Duplikate nur einmal', () => {
    const seen = new Set<string>();
    expect(parseLine(line(sample), 'x', seen)).not.toBeNull();
    expect(parseLine(line(sample), 'x', seen)).toBeNull();
  });

  it('nutzt 1h-Cache-Preise, wenn aufgeschlüsselt', () => {
    const s = structuredClone(sample) as any;
    s.message.usage.cache_creation = { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 2000 };
    const e = parseLine(line(s), 'x', new Set())!;
    expect(e.cost).toBeCloseTo((4000 + 10000 + 2000 * 8 + 2000) / 1e6, 6);
  });

  it('übernimmt costUSD, wenn vorhanden', () => {
    expect(parseLine(line({ ...sample, costUSD: 1.23 }), 'x', new Set())!.cost).toBe(1.23);
  });

  it('ignoriert Müll, Nutzerzeilen und synthetische Nachrichten', () => {
    const seen = new Set<string>();
    expect(parseLine('kein json', 'x', seen)).toBeNull();
    expect(parseLine(line({ type: 'user', timestamp: sample.timestamp, message: { content: 'hi' } }), 'x', seen)).toBeNull();
    expect(parseLine(line({ ...sample, message: { ...sample.message, id: 'm2', model: '<synthetic>' } }), 'x', seen)).toBeNull();
  });

  it('leitet Projektnamen aus Ordnern ab', () => {
    expect(projectFromDir('-Users-anna-code-shop')).toBe('shop');
  });
});

describe('pricing', () => {
  it('erkennt Modelle und Familien', () => {
    expect(priceFor('claude-sonnet-4-5-20250929').input).toBe(3);
    expect(priceFor('claude-opus-4-1-20250805').input).toBe(15);
    expect(priceFor('claude-haiku-4-5').output).toBe(5);
    expect(familyOf('claude-fable-5-2')).toBe('fable');
    expect(prettyModel('claude-opus-4-5-20251101')).toBe('Opus 4.5');
    expect(prettyModel('claude-3-5-sonnet-20241022')).toBe('Sonnet 3.5');
  });
  it('rechnet Cache-Lesen mit 10 % als Standard', () => {
    expect(costFor('claude-sonnet-4-6', { input: 0, output: 0, cacheRead: 1e6, cacheWrite5m: 0, cacheWrite1h: 0 })).toBeCloseTo(0.3);
  });
});

const mk = (ts: number, cost = 1, sessionId = 'a'): UsageEntry => ({
  ts, model: 'claude-opus-5-5', project: 'p', sessionId, input: 10, output: 10, cacheRead: 100, cacheWrite: 0, cost,
});

describe('aggregation', () => {
  const now = new Date('2026-12-09T15:30:00').getTime();
  const H = 3_600_000;

  it('teilt 5-Stunden-Blöcke korrekt und erkennt den aktiven Block', () => {
    const b = blocks([mk(now - 9 * H), mk(now - 8 * H), mk(now - 2 * H), mk(now - H)], now);
    expect(b).toHaveLength(2);
    expect(b[1].active).toBe(true);
    expect(b[1].totals.cost).toBe(2);
    expect(b[1].projectedCost).toBeGreaterThan(2);
  });

  it('füllt leere Tage im Verlauf', () => {
    const d = byDay([mk(now)], 7, now);
    expect(d).toHaveLength(7);
    expect(d[6].cost).toBe(1);
    expect(d[0].cost).toBe(0);
  });

  it('fasst Sessions zusammen', () => {
    const s = sessions([mk(now - H, 1, 'x'), mk(now, 2, 'x'), mk(now, 5, 'y')]);
    expect(s.find((r) => r.sessionId === 'x')!.cost).toBe(3);
    expect(s.find((r) => r.sessionId === 'x')!.messages).toBe(2);
  });

  it('baut einen vollständigen Snapshot aus Demo-Daten', () => {
    const snap = buildSnapshot(demoEntries(now), [], { preset: '30d' }, now, []);
    expect(snap.hasData).toBe(true);
    expect(snap.currentBlock?.active).toBe(true);
    expect(snap.efficiency.score).toBeGreaterThan(0);
    expect(snap.efficiency.score).toBeLessThanOrEqual(100);
    expect(snap.efficiency.insights.length).toBeGreaterThan(0);
    expect(snap.days.reduce((a, d) => a + d.cost, 0)).toBeCloseTo(snap.totals.cost, 6);
  });

  it('API-Snapshot rechnet Cache-Quote', () => {
    const a = buildApiSnapshot([{ ...mk(now), input: 100, cacheRead: 900, cacheWrite: 0 }], { preset: '30d' }, now);
    expect(a.cacheHitRate).toBeCloseTo(0.9);
  });
});

describe('format', () => {
  it('formatiert deutsch', () => {
    expect(formatMoney(10, { currency: 'USD', eurRate: 1 })).toMatch(/10,00\s\$/);
    expect(formatMoney(10, { currency: 'EUR', eurRate: 0.5 })).toMatch(/5,00\s€/);
    expect(formatTokens(1_250_000)).toBe('1,3 Mio.');
  });
});
