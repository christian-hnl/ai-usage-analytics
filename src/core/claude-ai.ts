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

/** Chat-Webseiten, die die Browser-Erweiterung mitzählt. claude.ai ist der Standard (auch für den Export). */
export type ChatSite = 'claude.ai' | 'chatgpt' | 'gemini';
export const CHAT_SITES: Record<ChatSite, { account: string; unknownModel: string; priceAs: string }> = {
  'claude.ai': { account: CLAUDE_AI_ACCOUNT, unknownModel: UNKNOWN_CHAT_MODEL, priceAs: 'claude-sonnet-5-5' },
  chatgpt: { account: 'ChatGPT', unknownModel: 'chatgpt-chat', priceAs: 'gpt-6.2-sol' },
  gemini: { account: 'Gemini', unknownModel: 'gemini-chat', priceAs: 'gemini-3.5-flash' },
};
export const CHAT_ACCOUNTS = Object.values(CHAT_SITES).map((s) => s.account);
const siteOf = (t: { site?: ChatSite }) => t.site ?? 'claude.ai';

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

/** ChatGPT: "gpt-6-2-sol" / "gpt-5-4-thinking" → "gpt-6.2-sol" / "gpt-5.4-thinking"; Gemini: "3.5 Pro" → "gemini-3.5-pro". */
export function normalizeSiteModel(site: ChatSite, name: string | null | undefined): string {
  if (site === 'claude.ai') return normalizeChatModel(name);
  const unknown = CHAT_SITES[site].unknownModel;
  const n = (name ?? '').toLowerCase().trim();
  if (!n) return unknown;
  if (site === 'chatgpt') {
    const m = n.match(/^(gpt-[a-z0-9.-]+|o\d[a-z0-9-]*)$/);
    return m ? m[1]!.replace(/^(gpt-\d+)-(\d+)(?=-|$)/, '$1.$2') : unknown;
  }
  const v = n.match(/(\d+(?:\.\d+)?)\s*(pro|flash-lite|flash)/) ?? n.match(/gemini[\s-]*(\d+(?:\.\d+)?)[\s-]*(pro|flash-lite|flash)/);
  if (v) return `gemini-${v[1]}-${v[2]}`;
  if (/\bpro\b|thinking|denken/.test(n)) return 'gemini-3-pro';
  return unknown;
}

/** Kosten-Schätzung als API-Gegenwert; ohne bekanntes Modell mit dem Standardmodell der Seite. */
function cost(model: string, input: number, output: number, cacheRead: number, ts: number): number {
  const fallback = Object.values(CHAT_SITES).find((s) => s.unknownModel === model);
  const priced = fallback ? fallback.priceAs : model;
  return costFor(priced, { input, output, cacheRead, cacheWrite5m: 0, cacheWrite1h: 0 }, ts);
}

export interface ChatTurn {
  /** fehlt bei claude.ai (ältere Daten und Export) */
  site?: ChatSite;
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
export const chatSession = (conversation: string, site: ChatSite = 'claude.ai') => `${site}-${conversation}`.slice(0, 120);
/** Schlüssel einer Antwort: gleiche Antwort aus Export und Erweiterung zählt einmal. */
export const turnKey = (t: Pick<ChatTurn, 'conversation' | 'index' | 'site'>) =>
  siteOf(t) === 'claude.ai' ? `${t.conversation}#${t.index}` : `${t.site}:${t.conversation}#${t.index}`;

export function chatEntry(t: ChatTurn): UsageEntry {
  const site = siteOf(t);
  const model = normalizeSiteModel(site, t.model);
  const input = estimateTokens(t.promptChars);
  const cacheRead = estimateTokens(t.historyChars);
  const output = estimateTokens(t.replyChars);
  return {
    ts: t.ts,
    model,
    project: CHAT_SITES[site].account,
    sessionId: chatSession(t.conversation, site),
    input,
    output,
    cacheWrite: 0,
    cacheRead,
    cost: cost(model, input, output, cacheRead, t.ts),
    account: CHAT_SITES[site].account,
  };
}

/** Ein eigener Prompt (nur Länge). index = Nummer der Antwort, die darauf folgt. */
export interface PromptMark {
  site?: ChatSite;
  conversation: string;
  index: number;
  ts: number;
  len: number;
}

export function chatPrompt(p: PromptMark): UsageEvent {
  const site = siteOf(p);
  const account = CHAT_SITES[site].account;
  return { ts: p.ts, sessionId: chatSession(p.conversation, site), project: account, kind: 'prompt', len: p.len, account };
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
  const site = o.site === undefined || o.site === 'claude.ai' ? undefined : o.site === 'chatgpt' || o.site === 'gemini' ? o.site : null;
  if (site === null) return null;
  if (!conversation || index === null || ts === null || historyChars === null || promptChars === null || replyChars === null) return null;
  return { ...(site ? { site } : {}), conversation, index, ts, model, historyChars, promptChars, replyChars };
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

/** Textlänge einer ChatGPT-Nachricht (content.parts, text oder result). */
function gptChars(msg: Json): number {
  const c = (msg.content ?? {}) as Json;
  let n = 0;
  for (const p of Array.isArray(c.parts) ? c.parts : []) n += typeof p === 'string' ? p.length : p && typeof p === 'object' ? str((p as Json).text).length : 0;
  n += str(c.text).length + str(c.result).length;
  return n;
}

/**
 * Liest conversations.json aus dem ChatGPT-Export (Einstellungen → Datenkontrollen → Exportieren).
 * Jedes Gespräch ist ein Baum (mapping); gezählt wird der sichtbare Zweig bis current_node.
 */
export function parseChatGptExport(data: unknown): { turns: ChatTurn[]; prompts: PromptMark[]; conversations: number } {
  const list = Array.isArray(data) ? (data as Json[]) : [];
  const turns: ChatTurn[] = [];
  const prompts: PromptMark[] = [];
  let conversations = 0;
  for (const conv of list) {
    if (!conv || typeof conv !== 'object' || !conv.mapping || typeof conv.mapping !== 'object') continue;
    const id = (str(conv.conversation_id) || str(conv.id)).replace(/[^A-Za-z0-9-]/g, '').slice(0, 64);
    if (id.length < 8) continue;
    const mapping = conv.mapping as Record<string, Json>;
    const chain: Json[] = [];
    const seen = new Set<string>();
    for (let node = str(conv.current_node); node && mapping[node] && !seen.has(node); node = str(mapping[node]!.parent)) {
      seen.add(node);
      if (mapping[node]!.message) chain.push(mapping[node]!.message as Json);
    }
    chain.reverse();
    let history = 0;
    let prompt = 0;
    let index = 0;
    let any = false;
    for (const m of chain) {
      const role = str(((m.author ?? {}) as Json).role);
      const ts = typeof m.create_time === 'number' ? m.create_time * 1000 : NaN;
      const chars = gptChars(m);
      if (role === 'user') {
        prompt += chars;
        if (Number.isFinite(ts) && chars > 0) prompts.push({ site: 'chatgpt', conversation: id, index, ts, len: chars });
        continue;
      }
      if (role !== 'assistant' || !Number.isFinite(ts) || chars === 0) {
        history += chars; // Werkzeug- und Systemtexte laufen im Verlauf mit
        continue;
      }
      const model = str(((m.metadata ?? {}) as Json).model_slug) || null;
      turns.push({ site: 'chatgpt', conversation: id, index: index++, ts, model, historyChars: history, promptChars: prompt, replyChars: chars });
      history += prompt + chars;
      prompt = 0;
      any = true;
    }
    if (any) conversations++;
  }
  return { turns, prompts, conversations };
}

/** Erkennt, ob conversations.json von claude.ai oder von ChatGPT stammt. */
export function parseChatExport(data: unknown): { turns: ChatTurn[]; prompts: PromptMark[]; conversations: number; source: 'claude.ai' | 'ChatGPT' } {
  const first = Array.isArray(data) ? (data as Json[]).find((c) => c && typeof c === 'object') : undefined;
  if (first && 'mapping' in first) return { ...parseChatGptExport(data), source: 'ChatGPT' };
  return { ...parseClaudeExport(data), source: 'claude.ai' };
}
