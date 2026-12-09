import { familyOf, priceFor } from './pricing';
import type { Check, CheckCategory, Efficiency, Insight, SessionRow, UsageEntry, UsageEvent } from './types';
import { PromptFlag } from './types';

/** Quellen (Stand Dez. 2026). */
export const SOURCES = {
  bestPractices: 'https://code.claude.com/docs/en/best-practices',
  costs: 'https://code.claude.com/docs/en/costs',
  caching: 'https://code.claude.com/docs/en/prompt-caching',
  sessions: 'https://claude.com/resources/articles/using-claude-code-session-management-and-1m-context',
  prompting: 'https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/be-clear-and-direct',
} as const;

export const CATEGORY_LABELS: Record<CheckCategory, string> = {
  context: 'Kontext & Sessions',
  cache: 'Prompt-Cache',
  model: 'Modellwahl',
  prompts: 'Prompts',
  steering: 'Steuerung',
  tools: 'Tools & Agenten',
  spend: 'Kostenverlauf',
};

const WEIGHTS: Record<CheckCategory, number> = {
  context: 0.2, cache: 0.2, model: 0.15, prompts: 0.15, steering: 0.1, tools: 0.1, spend: 0.1,
};

const BIG_CONTEXT = 200_000;
const PAUSE_MS = 5 * 60_000;

const pct = (v: number) => `${Math.round(v * 100)} %`;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ctxOf = (e: UsageEntry) => e.input + e.cacheRead + e.cacheWrite;

function status(value: number, good: number, tip: number, higherIsBetter: boolean): Check['status'] {
  if (higherIsBetter) return value >= good ? 'good' : value >= tip ? 'tip' : 'warn';
  return value <= good ? 'good' : value <= tip ? 'tip' : 'warn';
}

/**
 * Bewertet die Nutzung anhand der Empfehlungen aus der Claude-Code-Dokumentation
 * und einiger Faustregeln. Jeder Prüfpunkt sagt, was gemessen wurde und was zu tun ist.
 */
/** unit = Einheiten der Anzeige-Währung pro US-Dollar (Vergleichswerte von Anthropic sind in USD). */
export function analyze(entries: UsageEntry[], events: UsageEvent[], sess: SessionRow[], unit = 1): Efficiency {
  const checks: Check[] = [];
  const total = entries.reduce((a, e) => a + e.cost, 0);
  const main = entries.filter((e) => !e.sidechain);

  // ---------- Pro Session vorbereiten ----------
  const bySession = new Map<string, { entries: UsageEntry[]; prompts: number; corrections: number; clears: number; compacts: number; rewinds: number }>();
  const S = (id: string) => {
    let s = bySession.get(id);
    if (!s) bySession.set(id, (s = { entries: [], prompts: 0, corrections: 0, clears: 0, compacts: 0, rewinds: 0 }));
    return s;
  };
  for (const e of main) S(e.sessionId).entries.push(e);
  let prompts = 0, vague = 0, withContext = 0, criteria = 0, taskPrompts = 0, flagged = 0;
  let interrupts = 0, toolCalls = 0, toolErrors = 0, autoCompacts = 0, manualCompacts = 0, rewinds = 0;
  for (const ev of events) {
    const s = S(ev.sessionId);
    switch (ev.kind) {
      case 'prompt': {
        prompts++;
        s.prompts++;
        const f = ev.flags ?? 0;
        if (f) flagged++;
        if (f & PromptFlag.Correction) s.corrections++;
        if ((ev.len ?? 0) >= 40 && !(f & PromptFlag.Correction)) {
          taskPrompts++;
          if (f & (PromptFlag.FileRef | PromptFlag.Pasted | PromptFlag.Image)) withContext++;
          if (f & PromptFlag.Criteria) criteria++;
        }
        if (f & PromptFlag.Vague) vague++;
        break;
      }
      case 'interrupt': interrupts++; break;
      case 'toolCall': if (!ev.sidechain) toolCalls++; break;
      case 'toolError': toolErrors++; break;
      case 'compact': ev.trigger === 'manual' ? manualCompacts++ : autoCompacts++; s.compacts++; break;
      case 'command':
        if (ev.name === '/clear') s.clears++;
        if (ev.name === '/compact') { s.compacts++; manualCompacts++; }
        if (ev.name === '/rewind') { s.rewinds++; rewinds++; }
        break;
    }
  }
  const promptAnalysis = flagged > 0 || prompts === 0 ? prompts > 0 : false;

  // ---------- Kontext & Sessions ----------
  const bigCost = main.filter((e) => ctxOf(e) > BIG_CONTEXT).reduce((a, e) => a + e.cost, 0);
  const bigShare = total ? bigCost / total : 0;
  checks.push({
    id: 'big-context', category: 'context', title: 'Große Kontexte',
    status: status(bigShare, 0.05, 0.15, false), score: clamp(1 - bigShare / 0.3),
    metric: pct(bigShare), detail: `Anteil der Kosten aus Anfragen mit mehr als ${BIG_CONTEXT / 1000}k Tokens Kontext.`,
    advice: 'Jede Anfrage schickt den ganzen Verlauf mit. Zwischen unabhängigen Aufgaben /clear nutzen, in langen Aufgaben /compact mit einem Fokus, z. B. „/compact behalte die API-Änderungen und Testbefehle“.',
    evidence: 'docs', source: SOURCES.costs, saving: bigCost * 0.4,
  });

  const longSessions = [...bySession.values()].filter((s) => s.prompts >= 40);
  const longNoReset = longSessions.filter((s) => s.clears === 0 && s.compacts === 0);
  const sessionsWithPrompts = [...bySession.values()].filter((s) => s.prompts > 0).length;
  checks.push({
    id: 'long-sessions', category: 'context', title: 'Lange Sessions ohne Neustart',
    status: longNoReset.length === 0 ? 'good' : longNoReset.length / Math.max(1, sessionsWithPrompts) < 0.1 ? 'tip' : 'warn',
    score: clamp(1 - longNoReset.length / Math.max(1, longSessions.length)),
    metric: `${longNoReset.length} von ${longSessions.length}`,
    detail: 'Sessions mit 40 oder mehr Prompts, in denen weder /clear noch /compact vorkam.',
    advice: 'Faustregel von Anthropic: neue Aufgabe, neue Session. Bleib nur in einer Session, wenn die nächste Aufgabe direkt auf der vorherigen aufbaut.',
    evidence: 'docs', source: SOURCES.sessions,
  });

  const compactsTotal = autoCompacts + manualCompacts;
  checks.push({
    id: 'auto-compact', category: 'context', title: 'Kompaktierung selbst steuern',
    status: autoCompacts === 0 ? 'good' : manualCompacts >= autoCompacts ? 'good' : 'tip',
    score: autoCompacts === 0 ? 1 : 0.4 + 0.6 * (manualCompacts / Math.max(1, compactsTotal)),
    metric: `${autoCompacts} automatisch · ${manualCompacts} manuell`,
    detail: 'Wie oft Claude Code den Verlauf zusammengefasst hat, weil das Kontextfenster voll wurde.',
    advice: 'Automatische Zusammenfassungen verlieren manchmal Details, weil Claude nicht weiß, wohin es weitergeht. Kompaktiere früher selbst und sag dazu, was wichtig bleibt.',
    evidence: 'docs', source: SOURCES.sessions,
  });

  // ---------- Prompt-Cache ----------
  const prompt = entries.reduce((a, e) => a + ctxOf(e), 0);
  const cacheRead = entries.reduce((a, e) => a + e.cacheRead, 0);
  const cacheHitRate = prompt ? cacheRead / prompt : 0;
  let cacheSavings = 0;
  for (const e of entries) {
    const p = priceFor(e.model);
    cacheSavings += (e.cacheRead * (p.input - (p.cacheRead ?? p.input * 0.1))) / 1_000_000;
  }
  checks.push({
    id: 'cache-rate', category: 'cache', title: 'Cache-Quote',
    status: status(cacheHitRate, 0.85, 0.7, true), score: clamp(cacheHitRate / 0.9),
    metric: pct(cacheHitRate), detail: 'Anteil des Kontexts, der aus dem Prompt-Cache gelesen wurde. Das kostet etwa ein Zehntel des normalen Preises.',
    advice: cacheHitRate >= 0.85
      ? 'Läuft gut. Der Cache hat im Zeitraum etwa {amount} gespart.'
      : 'Arbeite zusammenhängend in einer Session und vermeide, CLAUDE.md, Tools oder das Modell mitten in einer Session zu wechseln. Jede Änderung am Anfang des Kontexts macht den Cache ungültig.',
    evidence: 'docs', source: SOURCES.caching, amount: cacheSavings,
  });

  // Cache-Fehlgriffe nach Pausen
  let missCost = 0, misses = 0;
  for (const s of bySession.values()) {
    const list = s.entries.sort((a, b) => a.ts - b.ts);
    for (let i = 1; i < list.length; i++) {
      const e = list[i];
      const ctx = ctxOf(e);
      if (e.ts - list[i - 1].ts > PAUSE_MS && ctx > 20_000 && e.cacheRead / ctx < 0.3) {
        misses++;
        const p = priceFor(e.model);
        missCost += (e.cacheWrite * p.input * (1.25 - 0.1)) / 1_000_000;
      }
    }
  }
  const missShare = total ? missCost / total : 0;
  checks.push({
    id: 'cache-miss', category: 'cache', title: 'Cache verfallen nach Pausen',
    status: status(missShare, 0.03, 0.1, false), score: clamp(1 - missShare / 0.2),
    metric: `${misses}× · ${pct(missShare)} der Kosten`,
    detail: 'Anfragen nach einer Pause von über 5 Minuten, bei denen der ganze Kontext neu eingelesen werden musste.',
    advice: 'Der Cache hält mit API-Key etwa 5 Minuten, im Abo etwa eine Stunde. Nach einer längeren Pause in einer großen Session ist ein frischer Start mit /clear und kurzer Zusammenfassung oft günstiger als weiterzumachen.',
    evidence: 'docs', source: SOURCES.bestPractices, saving: missCost * 0.8,
  });

  // ---------- Modellwahl ----------
  const shortPremium = sess.filter((s) => s.messages > 0 && s.messages < 8 && ['opus', 'fable'].includes(familyOf(s.mainModel)));
  const shortPremiumCost = shortPremium.reduce((a, s) => a + s.cost, 0);
  const shortShare = total ? shortPremiumCost / total : 0;
  checks.push({
    id: 'model-fit', category: 'model', title: 'Kleine Aufgaben mit großem Modell',
    status: shortPremium.length < 3 ? 'good' : status(shortShare, 0.05, 0.15, false),
    score: clamp(1 - shortShare / 0.3),
    metric: `${shortPremium.length} Sessions`,
    detail: 'Kurze Sessions (unter 8 Antworten), die mit Opus oder Fable liefen.',
    advice: 'Opus ist der gute Standard für Programmierarbeit. Für schnelle Fragen und Routine ist Sonnet günstiger (/model sonnet), Haiku passt für einfache Subagenten.',
    evidence: 'docs', source: SOURCES.bestPractices, saving: shortPremiumCost * 0.5,
  });

  const side = entries.filter((e) => e.sidechain);
  const sideCost = side.reduce((a, e) => a + e.cost, 0);
  const sideShare = total ? sideCost / total : 0;
  const sidePremium = side.filter((e) => ['opus', 'fable'].includes(familyOf(e.model))).reduce((a, e) => a + e.cost, 0);
  const sidePremiumShare = sideCost ? sidePremium / sideCost : 0;
  checks.push({
    id: 'subagents', category: 'model', title: 'Modell der Subagenten',
    status: side.length === 0 ? 'na' : sideShare > 0.2 && sidePremiumShare > 0.7 ? 'tip' : 'good',
    score: side.length === 0 ? 1 : sideShare > 0.2 && sidePremiumShare > 0.7 ? 0.6 : 1,
    metric: side.length === 0 ? 'keine Subagenten' : `${pct(sideShare)} der Kosten`,
    detail: 'Anteil der Kosten, die Subagenten verursacht haben, und wie viel davon mit Opus oder Fable lief.',
    advice: 'Subagenten erben standardmäßig das Modell der Session. Für einfache Jobs wie Dateien sammeln oder Links prüfen reicht „model: haiku“ in der Agent-Definition. Bitte außerdem um kurze Zusammenfassungen als Rückgabe.',
    evidence: 'docs', source: SOURCES.bestPractices, saving: sideShare > 0.2 ? sidePremium * 0.5 : undefined,
  });

  // ---------- Prompts ----------
  if (promptAnalysis && prompts >= 5) {
    const vagueShare = vague / prompts;
    checks.push({
      id: 'vague', category: 'prompts', title: 'Vage Aufträge',
      status: status(vagueShare, 0.1, 0.25, false), score: clamp(1 - vagueShare / 0.4),
      metric: pct(vagueShare), detail: 'Kurze Arbeitsaufträge wie „fix den Bug“ ohne Datei, Symptom oder Ziel.',
      advice: 'Nenne die Datei, beschreibe das Symptom und sag, woran man „fertig“ erkennt. Das spart meist eine Korrekturrunde. Beispiel: „Login schlägt nach Session-Timeout fehl. Schau dir den Token-Refresh in src/auth/ an, schreib einen fehlschlagenden Test und behebe es.“',
      evidence: 'docs', source: SOURCES.bestPractices,
    });
    const ctxShare = taskPrompts ? withContext / taskPrompts : 0;
    checks.push({
      id: 'context-given', category: 'prompts', title: 'Material mitgegeben',
      status: taskPrompts < 5 ? 'na' : status(ctxShare, 0.4, 0.2, true), score: taskPrompts < 5 ? 1 : clamp(ctxShare / 0.5),
      metric: pct(ctxShare), detail: 'Anteil der Aufträge mit Dateiverweis (@datei), eingefügtem Code, Log oder Screenshot.',
      advice: 'Wenn du das Material schon hast, gib es direkt mit: @pfad für Dateien, Screenshot einfügen, Logs per „cat error.log | claude -p …“. Das ist genauer und billiger als eine Beschreibung.',
      evidence: 'docs', source: SOURCES.bestPractices,
    });
    const critShare = taskPrompts ? criteria / taskPrompts : 0;
    checks.push({
      id: 'criteria', category: 'prompts', title: 'Prüfbares Ziel',
      status: taskPrompts < 5 ? 'na' : status(critShare, 0.3, 0.15, true), score: taskPrompts < 5 ? 1 : clamp(critShare / 0.4),
      metric: pct(critShare), detail: 'Anteil der Aufträge, die ein Ziel, einen Test oder ein erwartetes Ergebnis nennen.',
      advice: 'Gib Claude etwas, womit es die eigene Arbeit prüfen kann: einen Test, eine erwartete Ausgabe, einen Screenshot. Sonst meldet es „fertig“, ohne es zu wissen.',
      evidence: 'docs', source: SOURCES.bestPractices,
    });
  } else {
    checks.push({
      id: 'vague', category: 'prompts', title: 'Prompt-Analyse',
      status: 'na', score: 1, metric: 'aus', detail: 'Die lokale Prompt-Analyse ist ausgeschaltet oder es gibt zu wenige Prompts im Zeitraum.',
      advice: 'In den Einstellungen kannst du die lokale Prompt-Analyse einschalten. Der Text verlässt deinen Rechner dabei nicht.',
      evidence: 'heuristic',
    });
  }
  const loops = [...bySession.values()].filter((s) => s.corrections >= 3);
  checks.push({
    id: 'correction-loops', category: 'prompts', title: 'Korrekturschleifen',
    status: loops.length === 0 ? 'good' : loops.length / Math.max(1, sessionsWithPrompts) < 0.1 ? 'tip' : 'warn',
    score: clamp(1 - loops.length / Math.max(1, sessionsWithPrompts) / 0.2),
    metric: `${loops.length} Sessions`,
    detail: 'Sessions mit drei oder mehr korrigierenden Prompts („nein“, „immer noch nicht“, „stattdessen“ …).',
    advice: rewinds === 0
      ? 'Nach zwei erfolglosen Korrekturen lieber /clear und ein neuer, besserer Prompt mit dem Gelernten. Oder mit /rewind (zweimal Esc) zurückspringen, statt Korrekturen zu stapeln.'
      : 'Nach zwei erfolglosen Korrekturen lieber /clear und ein neuer, besserer Prompt mit dem Gelernten.',
    evidence: 'docs', source: SOURCES.bestPractices,
  });

  // ---------- Steuerung ----------
  const intRate = prompts ? interrupts / prompts : 0;
  checks.push({
    id: 'interrupts', category: 'steering', title: 'Unterbrechungen',
    status: prompts < 5 ? 'na' : intRate > 0.15 ? 'tip' : 'good', score: intRate > 0.15 ? 0.7 : 1,
    metric: `${interrupts}× (${Math.round(intRate * 100)} pro 100 Prompts)`,
    detail: 'Wie oft du Claude mit Esc gestoppt hast.',
    advice: intRate > 0.15
      ? 'Häufiges Abbrechen heißt oft, dass die Richtung vorher nicht klar war. Für größere Aufgaben erst den Plan-Modus (Shift+Tab) nutzen oder dich von Claude interviewen lassen und eine SPEC.md schreiben.'
      : 'Gut: Früh mit Esc eingreifen, sobald Claude abdriftet, spart Tokens. Schau besonders in der ersten Minute zu.',
    evidence: 'docs', source: SOURCES.bestPractices,
  });

  // ---------- Tools & Agenten ----------
  const errRate = toolCalls ? toolErrors / toolCalls : 0;
  checks.push({
    id: 'tool-errors', category: 'tools', title: 'Fehlgeschlagene Tool-Aufrufe',
    status: toolCalls < 20 ? 'na' : status(errRate, 0.05, 0.12, false), score: clamp(1 - errRate / 0.25),
    metric: `${pct(errRate)} von ${toolCalls.toLocaleString('de-DE')}`,
    detail: 'Anteil der Tool-Aufrufe (Bash, Edit, Read …), die mit einem Fehler zurückkamen.',
    advice: 'Viele Fehler kosten Runden. Schreib die wichtigsten Befehle (Build, Test, Lint) und Stolperfallen kurz in die CLAUDE.md, damit Claude sie nicht jedes Mal neu herausfinden muss.',
    evidence: 'docs', source: SOURCES.bestPractices,
  });
  const callsPerPrompt = prompts ? toolCalls / prompts : 0;
  checks.push({
    id: 'tool-intensity', category: 'tools', title: 'Suchaufwand pro Auftrag',
    status: prompts < 5 ? 'na' : callsPerPrompt > 25 ? 'tip' : 'good', score: clamp(1 - Math.max(0, callsPerPrompt - 15) / 30),
    metric: `${callsPerPrompt.toFixed(1).replace('.', ',')} Tool-Aufrufe pro Prompt`,
    detail: 'Wie viele Tool-Aufrufe Claude im Schnitt pro Auftrag braucht.',
    advice: 'Vage Aufträge lösen breites Suchen aus. Konkrete Dateien nennen, für typisierte Sprachen ein Code-Intelligence-Plugin installieren und lange Ausgaben (Tests, Logs) per Hook kürzen.',
    evidence: 'docs', source: SOURCES.costs,
  });

  // ---------- Kostenverlauf ----------
  const perDay = new Map<string, number>();
  for (const e of entries) {
    const d = new Date(e.ts);
    const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    perDay.set(k, (perDay.get(k) ?? 0) + e.cost);
  }
  const dayCosts = [...perDay.values()].sort((a, b) => a - b);
  const med = dayCosts.length ? dayCosts[Math.floor(dayCosts.length / 2)] : 0;
  const peaks = dayCosts.filter((c) => med > 0 && c > med * 3).length;
  checks.push({
    id: 'peaks', category: 'spend', title: 'Ausreißer-Tage',
    status: dayCosts.length < 5 ? 'na' : peaks === 0 ? 'good' : peaks <= 2 ? 'tip' : 'warn',
    score: clamp(1 - peaks / Math.max(1, dayCosts.length) / 0.2),
    metric: `${peaks} Tage`, detail: 'Tage, die mehr als dreimal so teuer waren wie ein typischer aktiver Tag.',
    advice: 'Schau dir die Sessions dieser Tage an. Oft stecken eine lange Session mit großem Kontext, Agent-Teams oder Hintergrundaufgaben dahinter, die weiterlaufen, während du nicht tippst.',
    evidence: 'heuristic', source: SOURCES.costs,
  });
  const avgDay = dayCosts.length ? total / dayCosts.length : 0;
  checks.push({
    id: 'per-day', category: 'spend', title: 'Kosten pro aktivem Tag',
    status: dayCosts.length === 0 ? 'na' : avgDay <= 30 * unit ? 'good' : 'tip', score: avgDay <= 30 * unit ? 1 : 0.7,
    metric: '{amount}', amount: avgDay,
    detail: 'Durchschnitt über die Tage mit Nutzung. Zum Vergleich laut Anthropic: rund 13 US-Dollar pro Entwickler und aktivem Tag in Unternehmen, bei 90 % unter 30 US-Dollar.',
    advice: avgDay <= 30 * unit ? 'Im üblichen Rahmen.' : 'Über dem Bereich, in dem 90 % der Nutzer liegen. Die Prüfpunkte zu Kontext und Modellwahl zeigen meist, woran es liegt.',
    evidence: 'docs', source: SOURCES.costs,
  });
  let outCost = 0;
  for (const e of entries) outCost += (e.output * priceFor(e.model).output) / 1_000_000;
  const outShare = total ? outCost / total : 0;
  checks.push({
    id: 'output-cost', category: 'spend', title: 'Anteil Output und Denken',
    status: status(outShare, 0.35, 0.5, false), score: clamp(1 - Math.max(0, outShare - 0.3) / 0.4),
    metric: pct(outShare), detail: 'Anteil der Kosten aus generierten Tokens. Dazu zählt auch das Nachdenken (Thinking).',
    advice: 'Für Routine wie Umbenennen oder erste Entwürfe reicht „/effort low“. „high“ oder „xhigh“ lohnt sich bei kniffligen Bugs, „max“ nur für sehr schwere Probleme.',
    evidence: 'docs', source: SOURCES.bestPractices,
  });

  // ---------- Score ----------
  const categories = (Object.keys(WEIGHTS) as CheckCategory[]).map((id) => {
    const cs = checks.filter((c) => c.category === id && c.status !== 'na');
    return { id, label: CATEGORY_LABELS[id], score: cs.length ? cs.reduce((a, c) => a + c.score, 0) / cs.length : null };
  });
  let wsum = 0, ssum = 0;
  for (const c of categories) if (c.score !== null) { wsum += WEIGHTS[c.id]; ssum += WEIGHTS[c.id] * c.score; }
  const score = entries.length && wsum ? Math.round((100 * ssum) / wsum) : 0;

  const rank = { warn: 0, tip: 1, good: 2, na: 3 };
  const insights: Insight[] = checks
    .filter((c) => c.status === 'warn' || c.status === 'tip')
    .sort((a, b) => rank[a.status] - rank[b.status] || (b.saving ?? 0) - (a.saving ?? 0))
    .slice(0, 4)
    .map((c) => ({ id: c.id, tone: c.status as Insight['tone'], title: c.title, body: c.advice, saving: c.saving, amount: c.amount }));
  if (!insights.length && entries.length) {
    insights.push({ id: 'all-good', tone: 'good', title: 'Keine Auffälligkeiten', body: 'Deine Nutzung folgt den wichtigsten Empfehlungen.' });
  }

  return {
    score,
    categories,
    checks,
    cacheHitRate,
    cacheSavings,
    avgCostPerSession: sess.length ? sess.reduce((a, s) => a + s.cost, 0) / sess.length : 0,
    outputShare: entries.reduce((a, e) => a + e.output, 0) / Math.max(1, entries.reduce((a, e) => a + e.input + e.output + e.cacheRead + e.cacheWrite, 0)),
    insights,
  };
}
