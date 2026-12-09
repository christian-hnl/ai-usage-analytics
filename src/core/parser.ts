import { costFor } from './pricing';
import { PromptFlag, type UsageEntry, type UsageEvent } from './types';

export interface ParseState {
  /** message.id:requestId, gegen doppelt geschriebene Streaming-Antworten */
  seen: Set<string>;
  /** tool_use-IDs, aus demselben Grund */
  toolSeen: Set<string>;
  /** tool_use-ID → Tool-Name, um Fehler einem Tool zuzuordnen */
  toolNames: Map<string, string>;
  /** Prompt-Texte lokal auf Merkmale prüfen */
  analyzePrompts: boolean;
}

export function newParseState(analyzePrompts = true): ParseState {
  return { seen: new Set(), toolSeen: new Set(), toolNames: new Map(), analyzePrompts };
}

export interface ParsedLine {
  usage: UsageEntry | null;
  events: UsageEvent[];
  /** Prompt-Text für das optionale KI-Review; wird nur im Arbeitsspeicher gehalten */
  promptText?: string;
}

const EMPTY: ParsedLine = { usage: null, events: [] };

/**
 * Liest eine Zeile aus einem Claude-Code-Transkript (~/.claude/projects/**\/*.jsonl).
 * Liefert die abrechenbare Antwort (falls vorhanden) und Ereignisse wie Prompts,
 * Tool-Aufrufe, Unterbrechungen, Befehle und Kompaktierungen.
 */
export function parseRecord(line: string, fallbackProject: string, state: ParseState): ParsedLine {
  if (!line || line.charCodeAt(0) !== 123 /* { */) return EMPTY;
  let obj: any;
  try {
    obj = JSON.parse(line);
  } catch {
    return EMPTY;
  }
  if (typeof obj?.timestamp !== 'string') return EMPTY;
  const ts = Date.parse(obj.timestamp);
  if (Number.isNaN(ts)) return EMPTY;
  const base = {
    ts,
    sessionId: String(obj.sessionId ?? 'unknown'),
    project: projectName(obj.cwd) ?? fallbackProject,
    sidechain: obj.isSidechain === true,
  };

  if (obj.type === 'assistant') return parseAssistant(obj, base, state);
  if (obj.type === 'user') return parseUser(obj, base, state);
  if (obj.type === 'system') return parseSystem(obj, base);
  return EMPTY;
}

/** Abwärtskompatibel: nur die abrechenbare Antwort. */
export function parseLine(line: string, fallbackProject: string, seen: Set<string>): UsageEntry | null {
  return parseRecord(line, fallbackProject, { seen, toolSeen: new Set(), toolNames: new Map(), analyzePrompts: false }).usage;
}

type Base = { ts: number; sessionId: string; project: string; sidechain: boolean };

function parseAssistant(obj: any, base: Base, state: ParseState): ParsedLine {
  const msg = obj.message;
  const events: UsageEvent[] = [];
  if (Array.isArray(msg?.content)) {
    for (const block of msg.content) {
      if (block?.type === 'tool_use' && typeof block.name === 'string') {
        const id = String(block.id ?? '');
        if (id && state.toolSeen.has(id)) continue;
        if (id) {
          state.toolSeen.add(id);
          state.toolNames.set(id, block.name);
        }
        events.push({ ...base, kind: 'toolCall', name: block.name });
      }
    }
  }

  const usage = msg?.usage;
  const model: string = msg?.model ?? 'unknown';
  if (!usage || model === '<synthetic>') return { usage: null, events };

  const key = `${msg.id ?? ''}:${obj.requestId ?? ''}`;
  if (key !== ':') {
    if (state.seen.has(key)) return { usage: null, events };
    state.seen.add(key);
  }

  const input = num(usage.input_tokens);
  const output = num(usage.output_tokens);
  const cacheRead = num(usage.cache_read_input_tokens);
  const cacheWrite = num(usage.cache_creation_input_tokens);
  const cc = usage.cache_creation;
  let w5 = cacheWrite;
  let w1h = 0;
  if (cc && typeof cc === 'object') {
    w1h = num(cc.ephemeral_1h_input_tokens);
    w5 = Math.max(0, cacheWrite - w1h);
  }
  if (input + output + cacheRead + cacheWrite === 0) return { usage: null, events };

  const cost =
    typeof obj.costUSD === 'number'
      ? obj.costUSD
      : costFor(model, { input, output, cacheRead, cacheWrite5m: w5, cacheWrite1h: w1h }, base.ts);

  return {
    usage: { ...base, model, input, output, cacheRead, cacheWrite, cost },
    events,
  };
}

const COMMAND_RE = /<command-name>\s*\/?([\w:-]+)\s*<\/command-name>/;

function parseUser(obj: any, base: Base, state: ParseState): ParsedLine {
  if (obj.isMeta || obj.isCompactSummary) return EMPTY;
  const content = obj.message?.content;
  const events: UsageEvent[] = [];
  let text = '';
  let image = false;

  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    for (const b of content) {
      if (b?.type === 'tool_result') {
        if (b.is_error === true) events.push({ ...base, kind: 'toolError', name: state.toolNames.get(String(b.tool_use_id)) });
      } else if (b?.type === 'text' && typeof b.text === 'string') text += (text ? '\n' : '') + b.text;
      else if (b?.type === 'image') image = true;
    }
  }
  text = text.trim();
  if (!text && !image) return { usage: null, events };

  if (text.startsWith('[Request interrupted by user')) {
    events.push({ ...base, kind: 'interrupt' });
    return { usage: null, events };
  }
  const cmd = text.match(COMMAND_RE);
  if (cmd) {
    events.push({ ...base, kind: 'command', name: `/${cmd[1]}` });
    return { usage: null, events };
  }
  if (text.includes('<local-command-stdout>') || text.startsWith('<command-message>') || text.startsWith('Caveat:')) {
    return { usage: null, events };
  }
  // Anweisungen an Subagenten sind keine Prompts des Menschen.
  if (base.sidechain) return { usage: null, events };

  const flags = state.analyzePrompts ? promptFlags(text) | (image ? PromptFlag.Image : 0) : 0;
  events.push({ ...base, kind: 'prompt', len: text.length, flags });
  return { usage: null, events, promptText: state.analyzePrompts ? text : undefined };
}

function parseSystem(obj: any, base: Base): ParsedLine {
  if (obj.subtype === 'compact_boundary') {
    const trigger = obj.compactMetadata?.trigger === 'manual' ? 'manual' : 'auto';
    return { usage: null, events: [{ ...base, kind: 'compact', trigger }] };
  }
  const content = typeof obj.content === 'string' ? obj.content : '';
  const cmd = content.match(COMMAND_RE);
  if (cmd) return { usage: null, events: [{ ...base, kind: 'command', name: `/${cmd[1]}` }] };
  return EMPTY;
}

const FILE_RE = /(^|\s)@[\w./~-]+|\b[\w-]+\.(tsx?|jsx?|mjs|cjs|py|go|rs|java|kt|swift|rb|php|cs|cpp|c|h|md|json|ya?ml|toml|css|scss|html|sql|sh|vue|svelte)\b|(^|\s)(\.{0,2}\/|~\/|[A-Z]:\\)[\w./\\-]+/;
const CORRECTION_RE = /^(nein|nee|no\b|nope|falsch|wrong|doch nicht|stattdessen|instead|das ist nicht|das war nicht|that'?s not|nicht so|immer noch|still\b|again\b|wieder\b|geht (immer )?noch nicht|funktioniert (immer )?noch nicht|it (still )?doesn'?t work|that didn'?t work|hat nicht funktioniert|du hast|you (forgot|missed|broke))/i;
const CRITERIA_RE = /\b(test\w*|soll(te|en)?|muss|müssen|erwart\w*|expected|should|must|fertig,? wenn|done when|akzeptanz\w*|so dass|sodass|ziel ist|goal is|damit)\b/i;
const TASK_RE = /\b(fix\w*|mach\w*|bau\w*|implement\w*|add|füg\w*|improve|verbesser\w*|änder\w*|change|update|refactor\w*|optimier\w*|clean ?up|aufräum\w*|schreib\w*|write|erstell\w*|create)\b/i;
const OK_RE = /^(ja|jo|ok(ay)?|yes|yep|go|weiter|continue|mach weiter|passt|danke|thanks|merge|commit|push|lgtm|\d+)[.!]*$/i;

/** Leitet Merkmale aus einem Prompt ab. Der Text selbst wird nicht gespeichert. */
export function promptFlags(text: string): number {
  let f = 0;
  const t = text.trim();
  if (FILE_RE.test(t)) f |= PromptFlag.FileRef;
  if (t.includes('```') || t.split('\n').length >= 6 || t.length > 1500) f |= PromptFlag.Pasted;
  if (CORRECTION_RE.test(t)) f |= PromptFlag.Correction;
  if (CRITERIA_RE.test(t)) f |= PromptFlag.Criteria;
  const words = t.split(/\s+/).filter(Boolean).length;
  if (!OK_RE.test(t) && words >= 2 && words <= 6 && TASK_RE.test(t) && !(f & (PromptFlag.FileRef | PromptFlag.Pasted | PromptFlag.Criteria))) {
    f |= PromptFlag.Vague;
  }
  return f;
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function projectName(cwd: unknown): string | null {
  if (typeof cwd !== 'string' || !cwd) return null;
  const parts = cwd.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? null;
}

/** Ordnername wie "-Users-anna-code-shop" → "shop" */
export function projectFromDir(dir: string): string {
  const parts = dir.split('-').filter(Boolean);
  return parts[parts.length - 1] ?? dir;
}
