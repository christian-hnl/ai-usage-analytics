import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fetchApiUsage } from '../electron/api';

// Kleiner Fake-Server, der die Usage-and-Cost-Analytics-API nachahmt (inkl. Seitenwechsel).
const requests: string[] = [];
let server: http.Server;
let base = '';

beforeAll(async () => {
  server = http.createServer((req, res) => {
    requests.push(`${req.method} ${req.url} beta=${req.headers['anthropic-beta'] ?? ''}`);
    const url = new URL(req.url!, 'http://x');
    const page = url.searchParams.get('page');
    const day = '2026-12-01T00:00:00Z';
    const end = '2026-12-02T00:00:00Z';
    let body: object;
    if (url.pathname.endsWith('/analytics/usage')) {
      body = page
        ? { data: [{ starting_at: day, ending_at: end, group: { model: 'claude-sonnet-5-5' }, usage: { uncached_input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 70, cache_creation: { ephemeral_5m_input_tokens: 5, ephemeral_1h_input_tokens: 0 }, total_tokens: 105, requests: 2, server_tool_use: {} } }], has_more: false, next_page: null, data_refreshed_at: end }
        : { data: [{ starting_at: day, ending_at: end, group: { model: 'claude-opus-5-5' }, usage: { uncached_input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 900, cache_creation: { ephemeral_5m_input_tokens: 10, ephemeral_1h_input_tokens: 5 }, total_tokens: 1065, requests: 3, server_tool_use: {} } }], has_more: true, next_page: 'p2', data_refreshed_at: end };
    } else {
      body = { data: [{ starting_at: day, ending_at: end, group: { model: 'claude-opus-5-5' }, cost: { amount: '1234.5', list_amount: '1234.5', currency: 'USD', requests: 3 } }], has_more: false, next_page: null, data_refreshed_at: end };
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe('Admin-API', () => {
  it('holt Nutzung und Kosten pro Tag und Modell, folgt Seiten', async () => {
    const now = Date.parse('2026-12-09T12:00:00Z');
    const rows = await fetchApiUsage('sk-ant-admin-test', 7, now, base);
    const opus = rows.find((r) => r.model === 'claude-opus-5-5')!;
    expect(opus.input).toBe(100);
    expect(opus.cacheRead).toBe(900);
    expect(opus.cacheWrite).toBe(15);
    expect(opus.cost).toBeCloseTo(12.345); // Cent → USD
    expect(rows.find((r) => r.model === 'claude-sonnet-5-5')!.output).toBe(20);
    expect(requests.some((r) => r.includes('page=p2'))).toBe(true);
    const first = requests[0];
    expect(first).toContain('/v1/organizations/analytics/usage');
    expect(first).toContain('time_bucket_width=1d');
    expect(first).toMatch(/group_by(%5B%5D|\[\])=model/);
  });
});
