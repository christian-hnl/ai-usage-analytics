import { describe, expect, it } from 'vitest';
import { clineModel, parseClineTask } from '../src/core/cline';
import { opencodeEntry } from '../src/core/opencode';
import { providerOf } from '../src/core/recap';

describe('Cline, Roo Code, Kilo Code', () => {
  const ui = JSON.stringify([
    { ts: 1_765_000_000_000, type: 'say', say: 'task', text: 'Bau mir einen Test' },
    { ts: 1_765_000_001_000, type: 'say', say: 'api_req_started', text: JSON.stringify({ request: '…', tokensIn: 1200, tokensOut: 300, cacheWrites: 5000, cacheReads: 0, cost: 0.0421 }) },
    { ts: 1_765_000_002_000, type: 'say', say: 'text', text: 'Antwort' },
    { ts: 1_765_000_003_000, type: 'say', say: 'api_req_started', text: JSON.stringify({ tokensIn: 50, tokensOut: 80, cacheWrites: 0, cacheReads: 5000 }) },
    { ts: 1_765_000_004_000, type: 'say', say: 'api_req_started', text: JSON.stringify({ request: 'abgebrochen' }) },
  ]);
  it('liest Tokens und übernimmt gemeldete Kosten', () => {
    const r = parseClineTask(ui, { tool: 'Roo Code', taskId: 't1', model: 'anthropic/claude-sonnet-5-5' });
    expect(r.entries).toHaveLength(2);
    expect(r.entries[0]).toMatchObject({ input: 1200, output: 300, cacheWrite: 5000, cost: 0.0421, account: 'Roo Code', model: 'claude-sonnet-5-5' });
    expect(r.entries[1]!.cost).toBeGreaterThan(0); // ohne Angabe nach Preistabelle
    expect(r.events.filter((e) => e.kind === 'prompt')).toHaveLength(1);
  });
  it('findet das Modell', () => {
    expect(clineModel('…<model>claude-opus-5-5</model>…', null)).toBe('claude-opus-5-5');
    expect(clineModel(null, JSON.stringify({ model_usage: [{ model_id: 'gpt-6.2-sol' }] }))).toBe('gpt-6.2-sol');
    expect(clineModel(null, null)).toBeNull();
  });
  it('ignoriert kaputte Dateien', () => {
    expect(parseClineTask('{kaputt', { tool: 'Cline', taskId: 'x', model: null }).entries).toEqual([]);
  });
});

describe('OpenCode', () => {
  const msg = { id: 'msg_1', sessionID: 'ses_1', role: 'assistant', modelID: 'claude-sonnet-5-5', providerID: 'anthropic', cost: 0.5, path: { cwd: '/home/u/shop' }, time: { created: 1_765_000_000_000 }, tokens: { input: 100, output: 200, reasoning: 50, cache: { read: 1000, write: 300 } } };
  it('liest Tokens, Projekt und Modell', () => {
    const e = opencodeEntry(msg)!;
    expect(e).toMatchObject({ msgId: 'msg_1', input: 100, output: 250, cacheRead: 1000, cacheWrite: 300, project: 'shop', account: 'OpenCode', sessionId: 'opencode-ses_1' });
    expect(e.cost).toBeGreaterThan(0);
    expect(e.cost).not.toBe(0.5); // bekanntes Modell: eigene Preistabelle
  });
  it('lokale Modelle kosten, was OpenCode sagt', () => {
    expect(opencodeEntry({ ...msg, modelID: 'qwen3:8b', cost: 0 })!.cost).toBe(0);
  });
  it('überspringt Nutzernachrichten, leere Antworten und Claude Code unter OpenCode', () => {
    expect(opencodeEntry({ ...msg, role: 'user' })).toBeNull();
    expect(opencodeEntry({ ...msg, tokens: { input: 0, output: 0 } })).toBeNull();
    expect(opencodeEntry({ ...msg, providerID: 'claude-agent' })).toBeNull();
    expect(opencodeEntry({ ...msg, modelID: undefined, model: { id: 'gpt-6.2-sol', providerID: 'openai' } })!.model).toBe('gpt-6.2-sol');
  });
  it('ordnet die Tools als eigene Anbieter ein', () => {
    expect(providerOf('OpenCode')).toBe('OpenCode');
    expect(providerOf('Roo Code')).toBe('Roo Code');
    expect(providerOf('Privat')).toBe('Claude Code');
  });
});
