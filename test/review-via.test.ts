import { describe, expect, it } from 'vitest';
import { claudeCandidates, parseClaudeOutput, reviewArgs } from '../src/core/claude-code';
import { limitPrompts, REVIEW_JSON_SCHEMA } from '../src/core/review-prompt';
import { createApp } from '../server/app';
import { Store } from '../server/store';

const output = { summary: 'Gut.', score: 140.4, strengths: ['a'], improvements: [{ title: 't', problem: 'p', before: 'b', after: 'a' }], habits: ['h'] };

describe('KI-Review über Claude Code', () => {
  it('ruft Claude Code abgeschottet auf', () => {
    const a = reviewArgs('opus');
    expect(a).toContain('--no-session-persistence');
    expect(a).toContain('--strict-mcp-config');
    expect(a[a.indexOf('--tools') + 1]).toBe('');
    expect(a[a.indexOf('--output-format') + 1]).toBe('json');
    expect(JSON.parse(a[a.indexOf('--json-schema') + 1]!)).toEqual(REVIEW_JSON_SCHEMA);
    // Prompts gehen nie über die Befehlszeile
    expect(a.join(' ')).not.toContain('<prompt');
  });

  it('liest das Ergebnis und begrenzt den Score', () => {
    const r = parseClaudeOutput(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: output, total_cost_usd: 0.07, modelUsage: { 'claude-opus-5-5': {} } }));
    expect(r.output.score).toBe(100);
    expect(r.model).toBe('claude-opus-5-5');
  });

  it('erklärt fehlende Anmeldung verständlich', () => {
    expect(() => parseClaudeOutput(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' }))).toThrow(/nicht angemeldet/);
    expect(() => parseClaudeOutput(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'x' }))).toThrow(/Format/);
    expect(() => parseClaudeOutput('kaputt')).toThrow(/lesbare/);
  });

  it('sucht an den üblichen Orten', () => {
    expect(claudeCandidates('/home/x', 'darwin')).toContain('/home/x/.local/bin/claude');
    expect(claudeCandidates('C:\\Users\\x', 'win32')[0]).toMatch(/claude\.exe$/);
  });

  it('begrenzt und schwärzt Prompts', () => {
    const p = limitPrompts(['mein key sk-ant-api03-abcdefghijklmnop', 'x'.repeat(5000), 7, ...Array(40).fill('a')]);
    expect(p).toHaveLength(30);
    expect(p[0]).toContain('[KEY]');
    expect(p[1]!.length).toBeLessThan(1300);
  });
});

describe('KI-Review auf dem eigenen Server', () => {
  const h = (t: string) => ({ 'content-type': 'application/json', authorization: `Bearer ${t}` });

  it('ist ohne Schalter aus und nur für Geräte erreichbar', async () => {
    const store = new Store(':memory:');
    const app = createApp(store, { password: 'ein-langes-passwort', secureCookies: false });
    const d = store.createDevice('Mac');
    expect((await app.request('/api/sync/review/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"prompts":["a"]}' })).status).toBe(401);
    expect(await (await app.request('/api/sync/review/status', { headers: h(d.token) })).json()).toEqual({ enabled: false, left: 0 });
    expect((await app.request('/api/sync/review/run', { method: 'POST', headers: h(d.token), body: '{"prompts":["a"]}' })).status).toBe(404);
  });

  it('führt aus, schwärzt vorher und hält das Tageslimit ein', async () => {
    const store = new Store(':memory:');
    const seen: string[][] = [];
    const app = createApp(store, {
      password: 'ein-langes-passwort', secureCookies: false,
      review: { perDay: 2, run: async (prompts) => { seen.push(prompts); return { output: { ...output, score: 70 }, model: 'claude-opus-5-5', costUsd: 0.05 }; } },
    });
    const d = store.createDevice('Mac');
    const run = () => app.request('/api/sync/review/run', { method: 'POST', headers: h(d.token), body: JSON.stringify({ prompts: ['bitte ich@example.test fragen'] }) });
    const r1 = await run();
    expect(r1.status).toBe(200);
    expect(((await r1.json()) as { output: { score: number } }).output.score).toBe(70);
    expect(seen[0]![0]).toContain('[E-MAIL]');
    expect((await run()).status).toBe(200);
    expect((await run()).status).toBe(429);
    expect(await (await app.request('/api/sync/review/status', { headers: h(d.token) })).json()).toEqual({ enabled: true, left: 0 });
    expect((await app.request('/api/sync/review/run', { method: 'POST', headers: h(d.token), body: '{"prompts":[]}' })).status).toBe(429);
  });
});
