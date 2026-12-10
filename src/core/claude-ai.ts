import { costFor } from './pricing';
import type { UsageEntry, UsageEvent } from './types';

/**
 * Chats auf claude.ai. Anthropic liefert dafür keine Token-Zahlen: Die App schätzt sie aus der Textlänge.
 * Zwei Quellen: der offizielle Datenexport (Einstellungen → Datenschutz → Daten exportieren) und die
 * optionale Browser-Erweiterung, die nur mitliest, was im eigenen Tab angezeigt wird.
 */
export const CLAUDE_AI_ACCOUNT = 'claude.ai';
export const CLAUDE_AI_PROJECT = 'claude.ai';
/** Modellname, wenn der Chat keins nennt. */
export const UNKNOWN_CHAT_MODEL = 'claude.ai-chat';

/** Grobe Schätzung: ~3,6 Zeichen je Token (deutscher und englischer Text gemischt). */
export const CHARS_PER_TOKEN = 3.6;
export const estimateTokens = (chars: number) => (chars > 0 ? Math.ceil(chars / CHARS_PER_TOKEN) : 0);

/** "Opus 5.5", "claude-opus-5-5", "Sonnet 5" → "claude-opus-5-5" usw.; sonst UNKNOWN_CHAT_MODEL. */
export function normalizeChatModel(name: string | null | undefined): string {
  if (!name) return UNKNOWN_CHAT_MODEL;
  const m = name.toLowerCase().match(/(opus|sonnet|haiku|fable|mythos)[\s-]*(\d+(?:[.-]\d+)?)?/);
  if (!m) return UNKNOWN_CHAT_MODEL;
  return m[2] ? `claude-${m[1]}-${m[2].replace('.', '-')}` : `claude-${m[1]}`;
}

/** Kosten-Schätzung als API-Gegenwert; ohne bekanntes Modell mit Sonnet-Preisen. */
function cost(model: string, input: number, output: number, cacheRead: number, ts: number): number {
  const priced = model === UNKNOWN_CHAT_MODEL ? 'claude-sonnet-5-5' : model;
  return costFor(priced, { input, output, cacheRead, cacheWrite5m: 0, cacheWrite1h: 0 }, ts);
}

export interface ChatTurn {
  conversation: string;
  /** Laufende Nummer der Antwort im Chat (stabil, damit nichts doppelt zählt) */
  index: number;
  ts: number;
  model: string | null;
  /** Zeichen des bisherigen Verlaufs vor diesem Prompt */
  historyChars: number;
  promptChars: number;
  replyChars: number;
}

/**
 * Eine Antwort als Nutzungseintrag. Der bisherige Verlauf wird bei jeder Antwort erneut verarbeitet und zählt
 * wie Cache-Lesen, der neue Prompt als Input, die Antwort als Output.
 */
export const chatSession = (conversation: string) => `claude.ai-${conversation}`.slice(0, 120);
/** Schlüssel einer Antwort: gleiche Antwort aus Export und Erweiterung zählt einmal. */
export const turnKey = (t: Pick<ChatTurn, 'conversation' | 'index'>) => `${t.conversation}#${t.index}`;

export function chatEntry(t: ChatTurn): UsageEntry {
  const model = normalizeChatModel(t.model);
  const input = estimateTokens(t.promptChars);
  const cacheRead = estimateTokens(t.historyChars);
  const output = estimateTokens(t.replyChars);
  return {
    ts: t.ts,
    model,
    project: CLAUDE_AI_PROJECT,
    sessionId: chatSession(t.conversation),
    input,
    output,
    cacheWrite: 0,
    cacheRead,
    cost: cost(model, input, output, cacheRead, t.ts),
    account: CLAUDE_AI_ACCOUNT,
  };
}

/** Ein eigener Prompt (nur Länge). index = Nummer der Antwort, die darauf folgt. */
export interface PromptMark {
  conversation: string;
  index: number;
  ts: number;
  len: number;
}

export function chatPrompt(p: PromptMark): UsageEvent {
  return { ts: p.ts, sessionId: chatSession(p.conversation), project: CLAUDE_AI_PROJECT, kind: 'prompt', len: p.len, account: CLAUDE_AI_ACCOUNT };
}

/** Prüft einen Eintrag der Browser-Erweiterung (nur Zahlen, keine Texte). */
export function validTurn(v: unknown): ChatTurn | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const n = (x: unknown, max: number) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max ? Math.floor(x) : null);
  const conversation = typeof o.conversation === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(o.conversation) ? o.conversation : null;
  const index = n(o.index, 100_000);
  const ts = n(o.ts, 4_102_444_800_000);
  const historyChars = n(o.historyChars, 50_000_000);
  const promptChars = n(o.promptChars, 5_000_000);
  const replyChars = n(o.replyChars, 5_000_000);
  const model = typeof o.model === 'string' ? o.model.slice(0, 60) : null;
  if (!conversation || index === null || ts === null || historyChars === null || promptChars === null || replyChars === null) return null;
  return { conversation, index, ts, model, historyChars, promptChars, replyChars };
}

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Textlänge einer Nachricht aus dem Export (text oder content[].text). */
function messageChars(m: Json): number {
  const content = Array.isArray(m.content) ? (m.content as Json[]) : [];
  let n = 0;
  for (const c of content) {
    if (!c || typeof c !== 'object') continue;
    if (typeof c.text === 'string') n += c.text.length;
    else if (typeof c.thinking === 'string') n += c.thinking.length;
    else if (c.input !== undefined) n += JSON.stringify(c.input).length;
    else if (c.content !== undefined) n += JSON.stringify(c.content).length;
  }
  if (n === 0) n = str(m.text).length;
  // Angehängte Texte (extracted_content) gehören zum Prompt
  for (const a of Array.isArray(m.attachments) ? (m.attachments as Json[]) : []) n += str(a?.extracted_content).length;
  return n;
}

/**
 * Liest conversations.json aus dem claude.ai-Export. Jede Antwort von Claude wird ein Eintrag, jeder eigene
 * Prompt ein Prompt-Ereignis. Texte werden nur gezählt, nicht gespeichert.
 */
export function parseClaudeExport(data: unknown): { turns: ChatTurn[]; prompts: PromptMark[]; conversations: number } {
  const list = Array.isArray(data) ? (data as Json[]) : [];
  const turns: ChatTurn[] = [];
  const prompts: PromptMark[] = [];
  let conversations = 0;
  for (const conv of list) {
    if (!conv || typeof conv !== 'object') continue;
    const id = str(conv.uuid) || str(conv.id);
    const msgs = Array.isArray(conv.chat_messages) ? (conv.chat_messages as Json[]) : [];
    if (!id || !msgs.length) continue;
    conversations++;
    const convModel = str(conv.model) || null;
    let history = 0;
    let prompt = 0;
    let index = 0;
    for (const m of msgs) {
      if (!m || typeof m !== 'object') continue;
      const ts = Date.parse(str(m.created_at) || str(m.updated_at));
      const chars = messageChars(m);
      if (m.sender === 'human') {
        prompt += chars;
        if (Number.isFinite(ts)) prompts.push({ conversation: id, index, ts, len: chars });
        continue;
      }
      if (m.sender !== 'assistant' || !Number.isFinite(ts)) continue;
      const turn: ChatTurn = { conversation: id, index: index++, ts, model: str(m.model) || convModel, historyChars: history, promptChars: prompt, replyChars: chars };
      turns.push(turn);
      history += prompt + chars;
      prompt = 0;
    }
  }
  return { turns, prompts, conversations };
}
