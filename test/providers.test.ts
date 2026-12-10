import { describe, expect, it } from 'vitest';
import { parseCodex } from '../src/core/codex';
import { geminiProject, parseGemini } from '../src/core/gemini';
import { entryId } from '../src/core/ids';
import { familyOf, priceFor, prettyModel } from '../src/core/pricing';
import { cursorEntry, fetchCursorUsage } from '../electron/cursor';
import { fetchOpenAiUsage, modelOfLineItem } from '../electron/openai';

const L = (o: unknown) => JSON.stringify(o);
const usage = (input: number, cached: number, output: number, total: number) => ({
  type: 'token_count',
  info: {
    last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output, reasoning_output_tokens: 10, total_tokens: input + output },
    total_token_usage: { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, total_tokens: total },
  },
});

describe('Codex', () => {
  const rollout = [
    L({ timestamp: '2026-12-01T10:00:00.000Z', type: 'session_meta', payload: { id: 'thread-1', session_id: 'root-1', cwd: '/Users/x/dev/shop', originator: 'codex_cli_rs' } }),
    L({ timestamp: '2026-12-01T10:00:01.000Z', type: 'turn_context', payload: { cwd: '/Users/x/dev/shop', model: 'gpt-6.2-sol' } }),
    L({ timestamp: '2026-12-01T10:00:02.000Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'geheim' }] } }),
    L({ timestamp: '2026-12-01T10:00:05.000Z', type: 'event_msg', payload: usage(10_000, 8_000, 500, 10_500) }),
    // Wiederholung mit gleicher Summe zählt nicht
    L({ timestamp: '2026-12-01T10:00:05.100Z', type: 'event_msg', payload: usage(10_000, 8_000, 500, 10_500) }),
    // Ratenlimit-Ping ohne info
    L({ timestamp: '2026-12-01T10:00:06.000Z', type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: {} } }),
    L({ timestamp: '2026-12-01T10:01:00.000Z', type: 'event_msg', payload: usage(12_000, 10_000, 800, 23_300) }),
    '{kaputt',
  ].join('\n');

  it('zählt jede Antwort einmal, gecachte Tokens getrennt', () => {
    const e = parseCodex(rollout, 'datei').entries;
    expect(e).toHaveLength(2);
    expect(e[0]).toMatchObject({ model: 'gpt-6.2-sol', project: 'shop', sessionId: 'root-1', input: 2_000, cacheRead: 8_000, output: 500, account: 'Codex' });
    // 2000 × 2 $ + 8000 × 0,10 $ + 500 × 10 $ pro Mio.
    expect(e[0]!.cost).toBeCloseTo((2_000 * 2 + 8_000 * 0.1 + 500 * 10) / 1e6, 10);
  });

  it('zählt Prompts und Tools, liest aber keine Texte', () => {
    const withPrompt = rollout + '\n' + L({ timestamp: '2026-12-01T10:00:01.500Z', type: 'event_msg', payload: { type: 'user_message', message: 'geheimer Text' } })
      + '\n' + L({ timestamp: '2026-12-01T10:00:03.000Z', type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: '{"cmd":"geheim"}' } });
    const r = parseCodex(withPrompt);
    expect(r.events.map((e) => [e.kind, e.len ?? e.name])).toEqual([['prompt', 13], ['toolCall', 'shell']]);
    expect(JSON.stringify(r)).not.toContain('geheim');
  });

  it('kopierte Ereignisse einer Abzweigung haben dieselbe ID', () => {
    const fork = rollout.replace('"id":"thread-1"', '"id":"thread-2","forked_from_id":"thread-1"');
    expect(parseCodex(fork).entries.map(entryId)).toEqual(parseCodex(rollout).entries.map(entryId));
  });
});

describe('Gemini CLI', () => {
  const msg = (id: string, ts: string, tokens: object) => ({ id, timestamp: ts, type: 'gemini', model: 'gemini-3.5-flash', content: 'antwort', tokens });
  it('liest JSONL mit Metadaten, Aktualisierungen und Zurückspulen', () => {
    const text = [
      L({ sessionId: 's-1', projectHash: 'abc', startTime: '2026-12-01T09:00:00Z', lastUpdated: '2026-12-01T09:10:00Z' }),
      L({ id: 'u1', timestamp: '2026-12-01T09:00:00Z', type: 'user', content: 'geheim' }),
      L(msg('g1', '2026-12-01T09:00:05Z', { input: 1000, output: 100, cached: 0, total: 1100 })),
      // dieselbe Nachricht noch einmal mit Endstand: zählt einmal
      L(msg('g1', '2026-12-01T09:00:05Z', { input: 1000, output: 200, cached: 400, thoughts: 50, tool: 20, total: 1270 })),
      L({ $rewindTo: 'u1' }),
      L(msg('g2', '2026-12-01T09:05:00Z', { input: 3000, output: 300, cached: 2000, total: 3300 })),
    ].join('\n');
    const { entries: e, events } = parseGemini(text, 'shop');
    expect(events.filter((x) => x.kind === 'prompt')).toEqual([expect.objectContaining({ kind: 'prompt', len: 6, sessionId: 's-1' })]);
    expect(e).toHaveLength(2);
    expect(e[0]).toMatchObject({ sessionId: 's-1', project: 'shop', input: 620, cacheRead: 400, output: 250, account: 'Gemini CLI' });
    expect(JSON.stringify(e)).not.toContain('geheim');
  });

  it('liest auch das alte JSON-Format', () => {
    const text = L({ sessionId: 's-2', projectHash: 'x', startTime: '', lastUpdated: '', messages: [msg('a', '2026-11-01T08:00:00Z', { input: 500, output: 50, cached: 0, total: 550 })] });
    expect(parseGemini(text, 'p').entries).toHaveLength(1);
  });

  it('benennt Hash-Ordner lesbar', () => {
    expect(geminiProject('a'.repeat(64))).toBe('Gemini-Projekt aaaaaaaa');
    expect(geminiProject('mein-projekt')).toBe('mein-projekt');
  });
});

describe('Preise und Namen', () => {
  it('ordnet Modelle Familien zu', () => {
    expect(familyOf('gpt-6.2-sol')).toBe('gpt');
    expect(familyOf('o4-mini')).toBe('gpt');
    expect(familyOf('gemini-3.5-flash')).toBe('gemini');
    expect(familyOf('claude-opus-5-5')).toBe('opus');
  });
  it('nimmt das spezifischste Preismuster', () => {
    expect(priceFor('gpt-5.4-mini').input).toBe(0.75);
    expect(priceFor('gpt-5.4').input).toBe(2.5);
    expect(priceFor('gemini-3.1-flash-lite').input).toBe(0.25);
    expect(priceFor('gemini-3.1-pro-preview').input).toBe(2);
  });
  it('zeigt Namen lesbar', () => {
    expect(prettyModel('gpt-6.2-sol')).toBe('GPT-6.2 Sol');
    expect(prettyModel('gemini-3.5-flash')).toBe('Gemini 3.5 Flash');
  });
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('OpenAI-Organisation', () => {
  it('verbindet Nutzung und Kosten pro Tag und Modell, mit Seiten', async () => {
    const day = 1_796_688_000; // ein Tagesbeginn (UTC)
    const calls: string[] = [];
    const f = (async (url: string) => {
      calls.push(url);
      if (url.includes('/usage/completions') && !url.includes('page=')) {
        return json({ data: [{ start_time: day, results: [{ model: 'gpt-6.2-sol', input_tokens: 1000, input_cached_tokens: 600, output_tokens: 50 }] }], has_more: true, next_page: 'p2' });
      }
      if (url.includes('/usage/completions')) return json({ data: [{ start_time: day + 86_400, results: [{ model: 'gpt-6.2-sol', input_tokens: 10, output_tokens: 1 }] }], has_more: false, next_page: null });
      return json({ data: [{ start_time: day, results: [
        { line_item: 'gpt-6.2-sol, input', amount: { value: 0.12, currency: 'usd' } },
        { line_item: 'gpt-6.2-sol, output', amount: { value: 0.03, currency: 'usd' } },
        { line_item: 'web search tool calls', amount: { value: 0.5, currency: 'usd' } },
      ] }], has_more: false });
    }) as typeof fetch;
    const rows = await fetchOpenAiUsage('sk-admin-x', 30, (day + 2 * 86_400) * 1000, f);
    const first = rows.find((r) => r.ts === day * 1000 && r.model === 'gpt-6.2-sol')!;
    expect(first).toMatchObject({ input: 400, cacheRead: 600, output: 50, account: 'OpenAI API' });
    expect(first.cost).toBeCloseTo(0.15);
    expect(rows.find((r) => r.model === 'web search tool calls')?.cost).toBe(0.5);
    expect(rows).toHaveLength(3);
    expect(calls.some((c) => c.includes('page=p2'))).toBe(true);
    expect(calls[0]).toContain('group_by=model');
  });
  it('liest das Modell aus dem Posten', () => {
    expect(modelOfLineItem('gpt-4o-2024-08-06, input')).toBe('gpt-4o-2024-08-06');
  });
});

describe('Cursor-Team', () => {
  it('nimmt die berechneten Cent als Kosten', () => {
    const e = cursorEntry({ timestamp: '1796688000000', model: 'claude-sonnet-5-5', conversationId: 'c1', projectName: 'shop', chargedCents: 12.5,
      tokenUsage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 300, cacheWriteTokens: 0, totalCents: 10 } });
    expect(e).toMatchObject({ ts: 1796688000000, cost: 0.125, input: 100, cacheRead: 300, project: 'shop', sessionId: 'c1', account: 'Cursor' });
  });
  it('blättert und filtert auf die E-Mail', async () => {
    const bodies: Record<string, unknown>[] = [];
    const f = (async (_u: string, init?: RequestInit) => {
      const b = JSON.parse(String(init!.body));
      bodies.push(b);
      expect(String((init!.headers as Record<string, string>).Authorization)).toMatch(/^Basic /);
      return json({ usageEvents: [{ timestamp: String(1796688000000 + b.page), model: 'gpt-6.1-terra', chargedCents: 1, tokenUsage: { inputTokens: 1, outputTokens: 1 } }], pagination: { hasNextPage: b.page < 2 } });
    }) as typeof fetch;
    const rows = await fetchCursorUsage('key_abcdefghij', 7, 'ich@example.test', 1796700000000, f);
    expect(rows).toHaveLength(2);
    expect(bodies[0]).toMatchObject({ email: 'ich@example.test', page: 1, pageSize: 1000 });
  });
});

describe('Codex-Planlimits', () => {
  it('liest 5-Stunden- und Wochenlimit aus token_count', () => {
    const lines = [
      JSON.stringify({ timestamp: '2026-12-10T08:00:00.000Z', type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: { primary: { used_percent: 12, window_minutes: 300, resets_at: 1797000000 }, secondary: { used_percent: 40, window_minutes: 10080, resets_in_seconds: 3600 }, plan_type: 'plus' } } }),
      JSON.stringify({ timestamp: '2026-12-10T09:00:00.000Z', type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: { primary: { used_percent: 30, window_minutes: 300 }, secondary: null, plan_type: 'plus' } } }),
    ].join('\n');
    const r = parseCodex(lines, 's');
    expect(r.limits?.plan).toBe('plus');
    expect(r.limits?.fiveHour?.pct).toBe(30);
    expect(r.limits?.sevenDay).toBeNull();
    const first = parseCodex(lines.split('\n')[0], 's').limits!;
    expect(first.fiveHour?.resetsAt).toBe(1797000000 * 1000);
    expect(first.sevenDay?.resetsAt).toBe(Date.parse('2026-12-10T08:00:00.000Z') + 3600_000);
  });
});
