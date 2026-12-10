import { describe, expect, it } from 'vitest';
import { chatEntry, normalizeChatModel, parseClaudeExport, validTurn, estimateTokens, UNKNOWN_CHAT_MODEL } from '../src/core/claude-ai';

const conv = {
  uuid: 'aaaaaaaa-1111-2222-3333-444444444444',
  name: 'Test',
  chat_messages: [
    { uuid: 'm1', sender: 'human', text: 'x'.repeat(360), created_at: '2026-12-01T10:00:00Z' },
    { uuid: 'm2', sender: 'assistant', content: [{ type: 'text', text: 'y'.repeat(720) }], created_at: '2026-12-01T10:00:20Z' },
    { uuid: 'm3', sender: 'human', text: 'z'.repeat(36), attachments: [{ extracted_content: 'a'.repeat(36) }], created_at: '2026-12-01T10:05:00Z' },
    { uuid: 'm4', sender: 'assistant', text: 'w'.repeat(36), created_at: '2026-12-01T10:05:10Z' },
  ],
};

describe('claude.ai-Export', () => {
  it('macht aus jeder Antwort einen Eintrag mit wachsendem Verlauf', () => {
    const r = parseClaudeExport([conv, { uuid: 'leer', chat_messages: [] }]);
    expect(r.conversations).toBe(1);
    expect(r.turns).toHaveLength(2);
    expect(r.prompts).toHaveLength(2);
    expect(r.turns[1]).toMatchObject({ index: 1, historyChars: 1080, promptChars: 72, replyChars: 36 });
    const e = chatEntry(r.turns[0]!);
    expect(e).toMatchObject({ account: 'claude.ai', project: 'claude.ai', input: 100, output: 200, cacheRead: 0, model: UNKNOWN_CHAT_MODEL });
    expect(e.cost).toBeGreaterThan(0);
  });
  it('erkennt Modellnamen', () => {
    expect(normalizeChatModel('Opus 5.5')).toBe('claude-opus-5-5');
    expect(normalizeChatModel('Claude Sonnet 5')).toBe('claude-sonnet-5');
    expect(normalizeChatModel('Irgendwas')).toBe(UNKNOWN_CHAT_MODEL);
    expect(estimateTokens(0)).toBe(0);
  });
  it('prüft Daten der Erweiterung streng', () => {
    expect(validTurn({ conversation: 'aaaaaaaa-1111', index: 0, ts: 1, historyChars: 0, promptChars: 5, replyChars: 9, model: 'Opus 5.5' })).not.toBeNull();
    expect(validTurn({ conversation: '../etc', index: 0, ts: 1, historyChars: 0, promptChars: 5, replyChars: 9 })).toBeNull();
    expect(validTurn({ conversation: 'aaaaaaaa-1111', index: -1, ts: 1, historyChars: 0, promptChars: 5, replyChars: 9 })).toBeNull();
    expect(validTurn({ conversation: 'aaaaaaaa-1111', index: 0, ts: 1, historyChars: 0, promptChars: 'x', replyChars: 9 })).toBeNull();
  });
});
