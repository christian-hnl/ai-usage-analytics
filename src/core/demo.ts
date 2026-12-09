import { promptFlags } from './parser';
import { costFor } from './pricing';
import type { UsageEntry, UsageEvent } from './types';

const SAMPLE_PROMPTS = [
  'fix den bug',
  'Login schlägt nach Session-Timeout fehl. Schau dir den Token-Refresh in src/auth/refresh.ts an, schreib einen fehlschlagenden Test und behebe es.',
  'mach das schöner',
  'Füge in @src/api/orders.ts eine Validierung für leere Warenkörbe hinzu. Erwartet: 400 mit Fehlermeldung, Test in orders.test.ts.',
  'nein, das ist nicht was ich meinte',
  'immer noch nicht, der Test schlägt weiter fehl',
  'ok weiter',
  'Refactor die Preislogik in pricing.ts so dass sie für alle Modelle eine Tabelle nutzt. Bestehende Tests müssen grün bleiben.',
  'Warum ist der Build langsam? Hier die Ausgabe:\n```\n...\n```',
  'schreib die README',
  'stattdessen bitte mit Zod validieren',
  'ja',
];

export interface DemoData {
  entries: UsageEntry[];
  events: UsageEvent[];
  prompts: string[];
}

/** Deterministische Beispieldaten für Vorschau, Screenshots und Tests. */
export function demoData(now: number, days = 120): DemoData {
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const projects = ['shop-frontend', 'api-gateway', 'claude-usage-tracker', 'notizen', 'infra'];
  const models = ['claude-opus-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
  const tools = ['Read', 'Read', 'Read', 'Edit', 'Edit', 'Bash', 'Bash', 'Grep', 'Glob', 'Write', 'Agent', 'WebFetch'];
  const entries: UsageEntry[] = [];
  const events: UsageEvent[] = [];
  const prompts: string[] = [];
  const dayMs = 86_400_000;

  const push = (e: Omit<UsageEntry, 'cost'>) => {
    entries.push({ ...e, cost: costFor(e.model, { input: e.input, output: e.output, cacheRead: e.cacheRead, cacheWrite5m: e.cacheWrite, cacheWrite1h: 0 }) });
  };

  for (let d = days - 1; d >= 0; d--) {
    const weekday = new Date(now - d * dayMs).getDay();
    // ältere Tage etwas weniger Nutzung, damit "Seit Beginn" einen Verlauf zeigt
    const ramp = d > 60 ? 0.5 : 1;
    const sessionsToday = weekday === 0 || weekday === 6 ? Math.floor(rnd() * 2 * ramp) : Math.round((2 + Math.floor(rnd() * 4)) * ramp);
    for (let s = 0; s < sessionsToday; s++) {
      const project = projects[Math.floor(rnd() * projects.length)];
      const model = models[Math.floor(rnd() * models.length)];
      const sessionId = `demo-${d}-${s}`;
      const msgs = rnd() < 0.3 ? 3 + Math.floor(rnd() * 5) : 15 + Math.floor(rnd() * 80);
      const big = rnd() < 0.15;
      const base = new Date(now - d * dayMs);
      base.setHours(8 + Math.floor(rnd() * 11), Math.floor(rnd() * 60), 0, 0);
      const start = Math.min(base.getTime(), now - 60_000 * (msgs + 1));
      let ctx = 12_000;
      let ts = start;
      let corrections = 0;
      for (let m = 0; m < msgs; m++) {
        const pause = rnd() < 0.04 ? 20 * 60_000 : 30_000 + rnd() * 90_000;
        ts += pause;
        if (ts > now) break;
        const meta = { ts, project, sessionId };
        if (m % 4 === 0) {
          let text = SAMPLE_PROMPTS[Math.floor(rnd() * SAMPLE_PROMPTS.length)];
          if (/^(nein|immer|stattdessen)/i.test(text)) corrections++;
          if (corrections > 3) text = SAMPLE_PROMPTS[1];
          events.push({ ...meta, kind: 'prompt', len: text.length, flags: promptFlags(text) });
          if (prompts.length < 400) prompts.push(text);
          if (rnd() < 0.05) events.push({ ...meta, ts: ts + 5_000, kind: 'interrupt' });
        }
        const toolName = tools[Math.floor(rnd() * tools.length)];
        events.push({ ...meta, ts: ts + 1_000, kind: 'toolCall', name: toolName });
        if (rnd() < 0.06) events.push({ ...meta, ts: ts + 2_000, kind: 'toolError', name: toolName === 'Read' ? 'Bash' : toolName });
        const afterPause = pause > 5 * 60_000;
        ctx = Math.min(ctx + 2_000 + rnd() * (big ? 9_000 : 3_500), big ? 400_000 : 180_000);
        if (ctx > 160_000 && !big && rnd() < 0.5) {
          events.push({ ...meta, kind: 'compact', trigger: rnd() < 0.7 ? 'auto' : 'manual' });
          ctx = 30_000;
        }
        const fresh = Math.round(200 + rnd() * 2_500);
        const cacheWrite = Math.round(afterPause ? ctx * 0.9 : rnd() < 0.15 ? ctx * 0.3 : 1_000 + rnd() * 3_000);
        const cacheRead = Math.round(Math.max(0, ctx - cacheWrite - fresh));
        const output = Math.round(150 + rnd() * 1_800);
        push({ ...meta, model, input: fresh, output, cacheRead, cacheWrite });
        if (toolName === 'Agent') {
          for (let k = 0; k < 4; k++) {
            push({ ...meta, ts: ts + 3_000 + k * 2_000, model, input: 500, output: 600, cacheRead: 15_000 + k * 3_000, cacheWrite: 2_000, sidechain: true });
          }
        }
      }
      if (rnd() < 0.2) events.push({ ts: ts + 1_000, project, sessionId, kind: 'command', name: '/clear' });
      if (rnd() < 0.1) events.push({ ts: ts + 2_000, project, sessionId, kind: 'command', name: '/model' });
    }
  }
  // Eine laufende Session in der letzten Stunde, damit das 5-Stunden-Fenster aktiv ist.
  for (let m = 0; m < 40; m++) {
    const ts = now - (40 - m) * 75_000;
    push({ ts, model: 'claude-opus-5-5', project: 'claude-usage-tracker', sessionId: 'demo-live', input: 800, output: 900, cacheRead: 30_000 + m * 2_500, cacheWrite: 1_500 });
    if (m % 5 === 0) events.push({ ts: ts - 1_000, project: 'claude-usage-tracker', sessionId: 'demo-live', kind: 'prompt', len: 120, flags: promptFlags(SAMPLE_PROMPTS[3]) });
    events.push({ ts: ts + 500, project: 'claude-usage-tracker', sessionId: 'demo-live', kind: 'toolCall', name: 'Edit' });
  }
  entries.sort((a, b) => a.ts - b.ts);
  events.sort((a, b) => a.ts - b.ts);
  return { entries, events, prompts };
}

/** Kompatibel zu früher. */
export function demoEntries(now: number, days = 30): UsageEntry[] {
  return demoData(now, days).entries;
}
