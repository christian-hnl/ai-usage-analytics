import { describe, expect, it } from 'vitest';
import { chatEntry, normalizeSiteModel, parseChatExport, turnKey, validTurn } from '../src/core/claude-ai';

describe('Chat-Webseiten', () => {
  it('erkennt Modelle je Seite', () => {
    expect(normalizeSiteModel('chatgpt', 'gpt-6-2-sol')).toBe('gpt-6.2-sol');
    expect(normalizeSiteModel('chatgpt', 'gpt-5-4-thinking')).toBe('gpt-5.4-thinking');
    expect(normalizeSiteModel('chatgpt', 'gpt-4o')).toBe('gpt-4o');
    expect(normalizeSiteModel('chatgpt', 'ChatGPT 6')).toBe('chatgpt-chat');
    expect(normalizeSiteModel('gemini', '3.5 Flash')).toBe('gemini-3.5-flash');
    expect(normalizeSiteModel('gemini', 'Gemini 3 Pro')).toBe('gemini-3-pro');
    expect(normalizeSiteModel('gemini', 'Schnell')).toBe('gemini-chat');
    expect(normalizeSiteModel('claude.ai', 'Opus 5.5')).toBe('claude-opus-5-5');
  });

  it('bucht ChatGPT und Gemini als eigene Konten mit Kosten', () => {
    const t = { site: 'chatgpt' as const, conversation: 'abcdef12-3456', index: 0, ts: Date.parse('2026-12-01'), model: 'gpt-6-2-sol', historyChars: 0, promptChars: 360, replyChars: 3600 };
    const e = chatEntry(t);
    expect(e.account).toBe('ChatGPT');
    expect(e.model).toBe('gpt-6.2-sol');
    expect(e.output).toBe(1000);
    expect(e.cost).toBeGreaterThan(0);
    const g = chatEntry({ ...t, site: 'gemini', model: null });
    expect(g.account).toBe('Gemini');
    expect(g.cost).toBeGreaterThan(0); // unbekanntes Modell mit Standardpreis
    expect(turnKey(t)).toBe('chatgpt:abcdef12-3456#0');
    expect(turnKey({ ...t, site: undefined })).toBe('abcdef12-3456#0');
  });

  it('prüft die Seite in Daten der Erweiterung', () => {
    const base = { conversation: 'abcdef12-3456', index: 1, ts: 1, model: null, historyChars: 0, promptChars: 1, replyChars: 1 };
    expect(validTurn({ ...base, site: 'gemini' })?.site).toBe('gemini');
    expect(validTurn(base)?.site).toBeUndefined();
    expect(validTurn({ ...base, site: 'evil' })).toBeNull();
  });

  it('liest den ChatGPT-Export entlang des sichtbaren Zweigs', () => {
    const msg = (role: string, text: string, t: number, slug?: string) => ({ author: { role }, create_time: t, content: { content_type: 'text', parts: [text] }, metadata: slug ? { model_slug: slug } : {} });
    const data = [{
      conversation_id: '11111111-2222-3333', current_node: 'd',
      mapping: {
        root: { message: null, parent: null },
        a: { message: msg('user', 'Hallo', 1_765_000_000), parent: 'root' },
        b: { message: msg('assistant', 'Verworfene Antwort', 1_765_000_010, 'gpt-6-2-sol'), parent: 'a' },
        c: { message: msg('assistant', 'Antwort eins', 1_765_000_020, 'gpt-6-2-sol'), parent: 'a' },
        x: { message: msg('user', 'Noch was', 1_765_000_030), parent: 'c' },
        d: { message: msg('assistant', 'Antwort zwei', 1_765_000_040, 'gpt-6-2-sol'), parent: 'x' },
      },
    }];
    const r = parseChatExport(data);
    expect(r.source).toBe('ChatGPT');
    expect(r.conversations).toBe(1);
    expect(r.turns.map((t) => t.replyChars)).toEqual([12, 12]);
    expect(r.turns[1]!.historyChars).toBe(5 + 12);
    expect(r.turns[0]!.site).toBe('chatgpt');
    expect(r.prompts).toHaveLength(2);
  });

  it('erkennt weiter den claude.ai-Export', () => {
    expect(parseChatExport([{ uuid: 'abcdefgh-1', chat_messages: [] }]).source).toBe('claude.ai');
  });
});
