import { createHash } from 'node:crypto';
import type { UsageEntry, UsageEvent } from './types';

/**
 * Stabile IDs für Einträge: derselbe Eintrag hat auf jedem Gerät dieselbe ID (gleicher Inhalt aus derselben
 * Claude-Code-Antwort). Darauf beruht, dass nichts doppelt zählt: Der Server speichert jede ID nur einmal,
 * und die App führt eigene und fremde Daten über diese ID zusammen. Konto und Kosten gehören bewusst nicht dazu.
 */
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function entryId(e: UsageEntry): string {
  return sha([e.sessionId, e.ts, e.model, e.input, e.output, e.cacheWrite, e.cacheRead].join('|')).slice(0, 32);
}
export function eventId(e: UsageEvent): string {
  return sha([e.sessionId, e.ts, e.kind, e.name ?? '', e.len ?? '', e.trigger ?? ''].join('|')).slice(0, 32);
}

/** Eigene und fremde Einträge zusammenführen, jeder Eintrag zählt genau einmal (eigener gewinnt). */
export function mergeUnique<T>(own: T[], other: T[], id: (x: T) => string): T[] {
  if (!other.length) return own;
  const seen = new Set(own.map(id));
  const out = own.slice();
  for (const x of other) {
    const k = id(x);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(x);
    }
  }
  return out;
}

/** Was noch hochgeladen werden muss: alles, was der Server noch nicht bestätigt hat, egal wie alt. */
export function pending<T>(list: T[], done: Set<string>, id: (x: T) => string): { item: T; id: string }[] {
  const out: { item: T; id: string }[] = [];
  for (const item of list) {
    const k = id(item);
    if (!done.has(k)) out.push({ item, id: k });
  }
  return out;
}
