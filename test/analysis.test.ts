import { describe, expect, it } from 'vitest';
import { buildSnapshot } from '../src/core/aggregate';
import { analyze } from '../src/core/analysis';
import { demoData } from '../src/core/demo';
import { newParseState, parseRecord, promptFlags } from '../src/core/parser';
import { previousRange, resolveRange } from '../src/core/range';
import { PromptFlag, type UsageEntry, type UsageEvent } from '../src/core/types';
import { redact, sample } from '../electron/review';

const L = (o: object) => JSON.stringify({ timestamp: '2026-12-08T10:00:00.000Z', sessionId: 's1', cwd: '/x/shop', ...o });

describe('Transkript-Ereignisse', () => {
  it('erkennt Prompts, Befehle, Unterbrechungen, Kompaktierung, Tools und Fehler', () => {
    const st = newParseState(true);
    const lines = [
      L({ type: 'user', message: { role: 'user', content: 'Füge in @src/api.ts Validierung hinzu, der Test soll grün sein' } }),
      L({ type: 'assistant', requestId: 'r1', message: { id: 'm1', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }], usage: { input_tokens: 10, output_tokens: 5 } } }),
      // gestreamtes Duplikat derselben Antwort
      L({ type: 'assistant', requestId: 'r1', message: { id: 'm1', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }], usage: { input_tokens: 10, output_tokens: 5 } } }),
      L({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'nope' }] } }),
      L({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } }),
      L({ type: 'user', message: { role: 'user', content: '<command-name>/clear</command-name>\n<command-message>clear</command-message>' } }),
      L({ type: 'system', subtype: 'local_command', content: '<command-name>/model</command-name>' }),
      L({ type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'manual', preTokens: 150000 } }),
      L({ type: 'user', isMeta: true, message: { role: 'user', content: 'Caveat: …' } }),
      L({ type: 'user', isSidechain: true, message: { role: 'user', content: 'Suche alle Importe' } }),
      L({ type: 'assistant', isSidechain: true, requestId: 'r2', message: { id: 'm2', model: 'claude-haiku-5-5', content: [], usage: { input_tokens: 10, output_tokens: 5 } } }),
    ];
    const events: UsageEvent[] = [];
    const usage: UsageEntry[] = [];
    const texts: string[] = [];
    for (const l of lines) {
      const r = parseRecord(l, 'x', st);
      events.push(...r.events);
      if (r.usage) usage.push(r.usage);
      if (r.promptText) texts.push(r.promptText);
    }
    const kinds = events.map((e) => `${e.kind}${e.name ? `:${e.name}` : ''}`);
    expect(kinds).toEqual(['prompt', 'toolCall:Read', 'toolError:Read', 'interrupt', 'command:/clear', 'command:/model', 'compact']);
    expect(events.find((e) => e.kind === 'compact')!.trigger).toBe('manual');
    expect(usage).toHaveLength(2);
    expect(usage[1].sidechain).toBe(true);
    const f = events[0].flags!;
    expect(f & PromptFlag.FileRef).toBeTruthy();
    expect(f & PromptFlag.Criteria).toBeTruthy();
    expect(texts).toHaveLength(1);
  });

  it('speichert ohne Prompt-Analyse weder Merkmale noch Text', () => {
    const r = parseRecord(L({ type: 'user', message: { content: 'fix den bug' } }), 'x', newParseState(false));
    expect(r.events[0].flags).toBe(0);
    expect(r.promptText).toBeUndefined();
  });
});

describe('Prompt-Merkmale', () => {
  it('erkennt vage, korrigierende und gute Prompts', () => {
    expect(promptFlags('fix den bug') & PromptFlag.Vague).toBeTruthy();
    expect(promptFlags('mach das schöner') & PromptFlag.Vague).toBeTruthy();
    expect(promptFlags('ja') & PromptFlag.Vague).toBeFalsy();
    expect(promptFlags('weiter') & PromptFlag.Vague).toBeFalsy();
    expect(promptFlags('nein, das ist falsch') & PromptFlag.Correction).toBeTruthy();
    expect(promptFlags('immer noch nicht, der Test schlägt fehl') & PromptFlag.Correction).toBeTruthy();
    expect(promptFlags('Schau dir src/auth/refresh.ts an') & PromptFlag.FileRef).toBeTruthy();
    expect(promptFlags('Hier der Fehler:\n```\nboom\n```') & PromptFlag.Pasted).toBeTruthy();
  });
});

describe('Zeiträume', () => {
  const now = new Date('2026-12-09T15:00:00').getTime();
  it('löst Schnellwahlen und eigene Zeiträume auf', () => {
    expect(resolveRange({ preset: 'today' }, now, null).days).toBe(1);
    expect(resolveRange({ preset: '30d' }, now, null).days).toBe(30);
    const y = resolveRange({ preset: 'year' }, now, null);
    expect(new Date(y.start).getMonth()).toBe(0);
    const all = resolveRange({ preset: 'all' }, now, new Date('2026-03-15T09:00:00').getTime());
    expect(new Date(all.start).getDate()).toBe(15);
    const c = resolveRange({ preset: 'custom', from: '2026-11-01', to: '2026-11-30' }, now, null);
    expect(c.days).toBe(30);
    expect(c.label).toContain('2026');
    expect(previousRange({ preset: 'all' }, all)).toBeNull();
    expect(previousRange({ preset: '30d' }, resolveRange({ preset: '30d' }, now, null))!.days).toBe(30);
  });
});

describe('Analyse und Statistik', () => {
  const now = new Date('2026-12-09T15:00:00').getTime();
  const d = demoData(now, 400);

  it('liefert Prüfpunkte mit Quelle, Score und Kategorien', () => {
    const snap = buildSnapshot(d.entries, d.events, { preset: '90d' }, now, []);
    const e = snap.efficiency;
    expect(e.checks.length).toBeGreaterThanOrEqual(15);
    expect(e.score).toBeGreaterThan(0);
    expect(e.score).toBeLessThanOrEqual(100);
    for (const c of e.checks.filter((c) => c.evidence === 'docs')) expect(c.source).toMatch(/^https:\/\//);
    expect(e.categories.every((c) => c.score === null || (c.score >= 0 && c.score <= 1))).toBe(true);
    expect(e.checks.some((c) => c.status === 'tip' || c.status === 'warn')).toBe(true);
  });

  it('erkennt große Kontexte und fehlende Neustarts', () => {
    const entries: UsageEntry[] = Array.from({ length: 60 }, (_, i) => ({
      ts: now - (60 - i) * 60_000, model: 'claude-opus-5-5', project: 'p', sessionId: 'big',
      input: 100, output: 100, cacheRead: 250_000, cacheWrite: 1000, cost: 1,
    }));
    const events: UsageEvent[] = entries.map((e) => ({ ts: e.ts, sessionId: 'big', project: 'p', kind: 'prompt', len: 80, flags: 0 }));
    const r = analyze(entries, events, []);
    expect(r.checks.find((c) => c.id === 'big-context')!.status).toBe('warn');
    expect(r.checks.find((c) => c.id === 'long-sessions')!.metric).toBe('1 von 1');
  });

  it('wählt die Balkengröße passend zum Zeitraum und rechnet "Seit Beginn"', () => {
    expect(buildSnapshot(d.entries, d.events, { preset: '30d' }, now, []).stats.granularity).toBe('day');
    expect(buildSnapshot(d.entries, d.events, { preset: 'year' }, now, []).stats.granularity).toBe('week');
    const all = buildSnapshot(d.entries, d.events, { preset: 'all' }, now, []);
    expect(all.stats.previous).toBeNull();
    expect(all.totals.cost).toBeCloseTo(d.entries.reduce((a, e) => a + e.cost, 0), 6);
    const s30 = buildSnapshot(d.entries, d.events, { preset: '30d' }, now, []).stats;
    expect(s30.previous).not.toBeNull();
    expect(s30.heatmap).toHaveLength(7);
    expect(s30.tools[0].calls).toBeGreaterThan(0);
  });
});

describe('KI-Review: Datenschutz', () => {
  it('schwärzt Geheimnisse und E-Mail-Adressen', () => {
    const t = redact('key sk-ant-api03-abcdefghijklmnop und ghp_abcdefghijklmnopqrstuvwxyz12 an anna@example.com, password=hunter2');
    expect(t).not.toMatch(/sk-ant-api03|ghp_|anna@|hunter2/);
  });
  it('lässt Bestätigungen und Duplikate weg', () => {
    const s = sample([{ ts: 3, text: 'ja' }, { ts: 2, text: 'Bitte die Tests in api.test.ts reparieren' }, { ts: 1, text: 'Bitte die Tests in api.test.ts reparieren' }]);
    expect(s).toEqual(['Bitte die Tests in api.test.ts reparieren']);
  });
});

import { convertEntries } from '../src/core/aggregate';
import { fxLookup, fxMissing, parseFrankfurter } from '../src/core/fx';
import { costFor, PRICE_HISTORY } from '../src/core/pricing';

describe('Kurse und Preise zum Zeitpunkt der Nutzung', () => {
  const fx = parseFrankfurter({ amount: 1, base: 'USD', start_date: '2026-12-01', end_date: '2026-12-05', rates: { '2026-12-01': { EUR: 0.9 }, '2026-12-02': { EUR: 0.95 }, '2026-12-05': { EUR: 0.8 }, kaputt: { EUR: 1 }, '2026-12-03': { EUR: 99 } } });

  it('liest die Frankfurter-Antwort und verwirft Unsinn', () => {
    expect(fx).toEqual({ '2026-12-01': 0.9, '2026-12-02': 0.95, '2026-12-05': 0.8 });
    expect(parseFrankfurter({ date: '2026-12-09', rates: { EUR: 0.86 } })).toEqual({ '2026-12-09': 0.86 });
    expect(parseFrankfurter(null)).toEqual({});
  });

  it('nimmt den Kurs des Tages, sonst den letzten davor', () => {
    const r = fxLookup(fx, 0.5);
    expect(r(Date.parse('2026-12-02T10:00:00Z'))).toBe(0.95);
    expect(r(Date.parse('2026-12-04T10:00:00Z'))).toBe(0.95); // Lücke: letzter Kurs davor
    expect(r(Date.parse('2026-11-20T10:00:00Z'))).toBe(0.9); // vor dem ersten: erster
    expect(r(Date.parse('2026-12-09T10:00:00Z'))).toBe(0.8);
    expect(fxLookup(null, 0.5)(0)).toBe(0.5);
  });

  it('rechnet jeden Eintrag mit seinem Tageskurs um, nicht mit dem heutigen', () => {
    const e = (day: string) => ({ ts: Date.parse(`${day}T12:00:00Z`), model: 'claude-opus-5-5', project: 'p', sessionId: 's', input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 10 });
    const out = convertEntries([e('2026-12-01'), e('2026-12-02')], { currency: 'EUR', fx, fallbackRate: 0.5 });
    expect(out.map((x) => x.cost)).toEqual([9, 9.5]);
    expect(convertEntries([e('2026-12-01')], { currency: 'USD', fx, fallbackRate: 0.5 })[0]!.cost).toBe(10);
  });

  it('lädt nur fehlende Tage nach', () => {
    expect(fxMissing({}, null, Date.now())).toBeNull();
    expect(fxMissing(fx, Date.parse('2026-12-03T00:00:00Z'), Date.parse('2026-12-09T12:00:00Z'))).toEqual({ from: '2026-12-05', to: '2026-12-09' });
    expect(fxMissing(fx, Date.parse('2026-12-03T00:00:00Z'), Date.parse('2026-12-05T12:00:00Z'))).toBeNull();
    // Nutzung vor dem ersten bekannten Kurs: ältere Kurse mit einer Woche Puffer nachladen
    expect(fxMissing(fx, Date.parse('2026-11-28T00:00:00Z'), Date.parse('2026-12-05T12:00:00Z'))).toEqual({ from: '2026-11-21', to: '2026-12-05' });
  });

  it('rechnet alte Anfragen zum damaligen Modellpreis', () => {
    const t = { input: 1_000_000, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 };
    const change = Date.parse('2026-06-01T00:00:00Z');
    PRICE_HISTORY.push({ match: /opus-5-5/, until: change, price: { input: 6, output: 30 } });
    try {
      expect(costFor('claude-opus-5-5', t, change - 1000)).toBe(6);
      expect(costFor('claude-opus-5-5', t, change + 1000)).toBe(4);
      expect(costFor('claude-opus-5-5', t)).toBe(4);
    } finally {
      PRICE_HISTORY.pop();
    }
  });
});

import { parseStatusline } from '../src/core/limits';

describe('Abo-Limits', () => {
  it('liest die Antwort von /api/oauth/usage', () => {
    const now = Date.UTC(2026, 11, 9, 12);
    const at = now - 60_000;
    const l = parseStatusline({ at, rate_limits: { five_hour: { used_percentage: 42.5, resets_at: now / 1000 + 3600 }, seven_day: { used_percentage: 63 } } }, 'Privat', now);
    expect(l.error).toBeNull();
    expect(l.fiveHour).toEqual({ pct: 42.5, resetsAt: now + 3_600_000 });
    expect(l.sevenDay).toEqual({ pct: 63, resetsAt: null });
    expect(l.fetchedAt).toBe(at);
    // abgelaufenes Fenster zählt wieder bei 0
    expect(parseStatusline({ at, rate_limits: { five_hour: { used_percentage: 90, resets_at: now / 1000 - 1 } } }, 'x', now).fiveHour).toEqual({ pct: 0, resetsAt: null });
    expect(parseStatusline({ at }, 'x', now).error).toMatch(/keine Abo-Limits/);
    expect(parseStatusline(null, 'x', now).error).toMatch(/nächsten Antwort/);
  });
});
