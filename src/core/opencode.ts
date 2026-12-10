import { costFor, knownModel } from './pricing';
import type { UsageEntry } from './types';

/** Kontoname für OpenCode-Einträge. */
export const OPENCODE_ACCOUNT = 'OpenCode';

/**
 * Eine Assistenten-Nachricht von OpenCode, wie sie in `storage/message/<session>/<id>.json` (1.x Dateien),
 * in der Tabelle `message.data` (1.x SQLite) oder in `session_message.data` (2.x) steht.
 * Token-Felder: tokens.input/output/reasoning/cache.read/cache.write, Modell in modelID oder model.id.
 */
export function opencodeEntry(raw: unknown, fallback: { id?: string; session?: string; cwd?: string } = {}): (UsageEntry & { msgId: string }) | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, any>;
  if (m.role && m.role !== 'assistant') return null;
  // Läuft Claude Code unter OpenCode, zählt Claude Code das schon selbst.
  const provider = String(m.providerID ?? m.model?.providerID ?? '');
  if (provider === 'claude-agent') return null;
  const t = m.tokens ?? {};
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const input = n(t.input);
  const output = n(t.output) + n(t.reasoning);
  const cacheRead = n(t.cache?.read);
  const cacheWrite = n(t.cache?.write);
  if (!input && !output && !cacheRead && !cacheWrite) return null;
  const ts = n(m.time?.created);
  if (!ts) return null;
  const model = String(m.modelID ?? m.model?.id ?? 'opencode').slice(0, 80);
  const session = String(m.sessionID ?? fallback.session ?? 'opencode').slice(0, 100);
  const cwd = String(m.path?.cwd ?? fallback.cwd ?? '');
  const project = cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() ?? OPENCODE_ACCOUNT : OPENCODE_ACCOUNT;
  // Bekannte Modelle nach unserer Preistabelle (Tageskurs, Preisstand), sonst OpenCodes eigener Wert (z. B. 0 bei lokalen Modellen).
  const own = typeof m.cost === 'number' && Number.isFinite(m.cost) && m.cost >= 0 && m.cost < 1000 ? m.cost : 0;
  const cost = knownModel(model) ? costFor(model, { input, output, cacheWrite5m: cacheWrite, cacheWrite1h: 0, cacheRead }, ts) : own;
  return { msgId: String(m.id ?? fallback.id ?? `${session}:${ts}`), ts, model, project, sessionId: `opencode-${session}`, input, output, cacheWrite, cacheRead, cost, account: OPENCODE_ACCOUNT };
}
