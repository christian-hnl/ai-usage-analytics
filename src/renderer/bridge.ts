import { buildApiSnapshot, buildSnapshot } from '../core/aggregate';
import { demoData } from '../core/demo';
import { moneyState } from '../core/money';
import { costFor } from '../core/pricing';
import { EMPTY_UPDATE } from '../core/update';
import type { PromptReview, ReviewState } from '../core/review-types';
import { DEFAULT_SETTINGS, type AppState, type Settings, type SubscriptionLimits, type UsageEntry } from '../core/types';
import type { TrackerApi } from '../../electron/preload';
import { webBridge } from './web';

declare global {
  interface Window {
    tracker?: TrackerApi;
  }
}

const DEMO_REVIEW: PromptReview = {
  createdAt: Date.now() - 2 * 3_600_000,
  model: 'claude-opus-5-5',
  prompts: 30,
  costUsd: 0.09,
  score: 64,
  summary:
    'Deine ausführlichen Aufträge sind stark: Sie nennen Datei, Ziel und Test. Daneben gibt es viele sehr kurze Aufträge ohne Ziel und einige Korrekturschleifen, die mehr kosten als ein neuer, klarer Prompt.',
  strengths: ['Dateien werden oft direkt mit @ verwiesen', 'Erwartetes Ergebnis wird häufig genannt', 'Kurze Bestätigungen halten den Fluss'],
  improvements: [
    {
      title: 'Kurze Aufträge mit Ziel versehen',
      problem: 'Aufträge wie „fix den bug“ zwingen Claude zum breiten Suchen und kosten meist eine Korrekturrunde.',
      before: 'fix den bug',
      after: 'Der Checkout zeigt nach dem Bezahlen eine leere Seite. Schau in src/checkout/confirm.tsx nach, schreib einen Test, der das reproduziert, und behebe es.',
    },
    {
      title: 'Nach zwei Korrekturen neu ansetzen',
      problem: 'In mehreren Sessions folgen drei oder mehr Korrekturen aufeinander. Jeder weitere Versuch liest die gescheiterten mit.',
      before: 'immer noch nicht, der Test schlägt weiter fehl',
      after: '/clear, dann: „Der Test orders.test.ts › leerer Warenkorb erwartet 400, bekommt 500. Ursache liegt vermutlich in validateCart(). Bitte nur dort ändern.“',
    },
  ],
  habits: ['Vor jedem neuen Thema /clear', 'Bei Aufträgen immer ein „fertig, wenn …“ anhängen', 'Nach der zweiten Korrektur zurückspulen statt weiter korrigieren'],
};

/** Im Browser (Vorschau, Screenshots) ohne Electron: Demo-Daten. */
function demoBridge(): TrackerApi {
  const now = Date.now();
  const params = new URLSearchParams(location.search);
  // ?leer zeigt den ersten Start ohne Daten
  const data = params.has('leer') ? { ...demoData(now, 400), entries: [], events: [] } : demoData(now, 400);
  let settings: Settings = { ...DEFAULT_SETTINGS, accounts: [{ id: 'privat', name: 'Privat', configDir: null, local: true, subscription: true, api: false }, { id: 'arbeit', name: 'Arbeit', configDir: '~/.claude-arbeit', local: true, subscription: true, api: true }], range: params.get('range') ? { preset: params.get('range') as Settings['range']['preset'] } : DEFAULT_SETTINGS.range };
  const listeners = new Set<(s: AppState) => void>();
  const withApi = params.has('api');
  const review: ReviewState = {
    keyConfigured: true,
    via: 'local',
    ready: true,
    hint: 'Claude Code ist angemeldet. Das Review läuft über dein Claude-Abo, ohne Extrakosten.',
    estimate: { prompts: 30, inputTokens: 4200, costUsd: 0, model: 'claude-opus-5-5' },
    preview: data.prompts.slice(0, 6),
    last: params.has('noreview') ? null : DEMO_REVIEW,
    running: false,
    error: null,
  };
  // Vorschau: plausible Tageskurse, damit die Umrechnung sichtbar ist
  const fx: Record<string, number> = {};
  for (let d = 0; d < 420; d++) {
    const day = new Date(now - d * 86_400_000);
    if (day.getUTCDay() === 0 || day.getUTCDay() === 6) continue;
    fx[day.toISOString().slice(0, 10)] = Math.round((0.86 + 0.05 * Math.sin(d / 40) + 0.01 * Math.sin(d / 7)) * 10000) / 10000;
  }
  const make = (): AppState => {
    const mon = moneyState(settings, fx);
    const lim = (account: string, plan: string, a: number, b: number, opus: number | null): SubscriptionLimits => ({
      account, plan, fetchedAt: now - 60_000, error: null,
      fiveHour: { pct: a, resetsAt: now + 2.3 * 3_600_000 }, sevenDay: { pct: b, resetsAt: now + 3.2 * 86_400_000 },
      sevenDayOpus: opus === null ? null : { pct: opus, resetsAt: now + 3.2 * 86_400_000 }, sevenDaySonnet: null,
    });
    const allLimits = [lim('Privat', 'Max 5×', 42, 63, 71), lim('Arbeit', 'Pro', 88, 35, null), lim('Codex', 'ChatGPT Plus', 18, 27, null)];
    const f = settings.accountFilter;
    // Ein Teil der Demo-Nutzung stammt aus anderen Werkzeugen
    const other = (e: UsageEntry, account: string, model: string) => ({ ...e, account, model, cost: costFor(model, { input: e.input, output: e.output, cacheRead: e.cacheRead, cacheWrite5m: 0, cacheWrite1h: 0 }) });
    // Ganze Sessions einem Werkzeug bzw. Konto zuordnen
    const accountOf = (sid: string) => {
      let h = 0;
      for (const ch of sid) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      return h % 6 === 1 ? 'Codex' : h % 11 === 2 ? 'Gemini CLI' : h % 13 === 3 ? 'Cursor' : h % 3 === 0 ? 'Arbeit' : 'Privat';
    };
    const MODEL: Record<string, string> = { Codex: 'gpt-6.2-sol', 'Gemini CLI': 'gemini-3.5-flash', Cursor: 'gpt-6.1-terra' };
    const tagged = data.entries.map((e) => {
      const acc = accountOf(e.sessionId);
      return MODEL[acc] ? other(e, acc, MODEL[acc]!) : { ...e, account: acc };
    });
    const taggedEvents = data.events.map((v) => ({ ...v, account: accountOf(v.sessionId) })).filter((v) => v.account !== 'Cursor');
    const pick = <T extends { account?: string }>(l: T[]) => (f ? l.filter((e) => e.account === f) : l);
    return {
    limits: f ? allLimits.filter((l) => l.account === f) : allLimits,
    accountNames: ['Privat', 'Arbeit', 'Codex', 'Gemini CLI', 'Cursor'],
    accountKeys: settings.accounts.map((a) => ({ id: a.id, name: a.name, keyConfigured: a.api, statusline: a.subscription })),
    money: mon.money,
    moneyNow: mon.moneyNow,
    fxInfo: mon.fxInfo,
    local: buildSnapshot(pick(tagged), pick(taggedEvents), settings.range, now, ['~/.claude/projects (Demo-Daten)'], mon.opts),
    sync: { configured: false, url: null, device: null, lastSync: null, error: null, remoteEntries: 0 },
    api: withApi
      ? { configured: true, fetchedAt: now - 600_000, error: null, loading: false, ...buildApiSnapshot(data.entries.map((e) => ({ ...e, cost: e.cost * 1.7 })), settings.range, now, mon.opts) }
      : { configured: false, fetchedAt: null, error: null, loading: false, ...buildApiSnapshot([], settings.range, now) },
    review,
    providers: {
      codex: { enabled: settings.tools.codex, sessions: settings.tools.codex ? 84 : 0 },
      gemini: { enabled: settings.tools.gemini, sessions: settings.tools.gemini ? 23 : 0 },
      cline: { enabled: settings.tools.cline !== false, found: settings.tools.cline !== false ? { 'Roo Code': 12, Cline: 4 } : {} },
      opencode: { enabled: settings.tools.opencode !== false, sessions: settings.tools.opencode !== false ? 9 : 0, note: null },
      openai: { keyConfigured: withApi, error: null, fetchedAt: withApi ? now - 600_000 : null },
      claudeAi: { answers: 412, conversations: 57, importedAt: now - 86_400_000, lastLive: now - 120_000, paired: true, bySite: { 'claude.ai': 301, ChatGPT: 88, Gemini: 23 } },
      cursor: { keyConfigured: true, error: null, fetchedAt: now - 1_200_000, email: settings.cursorEmail },
    },
    update: location.search.includes('update')
      ? { ...EMPTY_UPDATE, available: '0.6.0', url: 'https://github.com/christian-hnl/ai-usage-analytics/releases/latest', checkedAt: now, ready: location.search.includes('win'), automatic: location.search.includes('win') }
      : { ...EMPTY_UPDATE, checkedAt: now },
    settings,
    platform: navigator.platform.toLowerCase().includes('win') ? 'win32' : 'darwin',
    version: 'Vorschau',
    };
  };
  const emit = () => listeners.forEach((l) => l(make()));
  return {
    getState: async () => make(),
    refresh: async () => make(),
    setSettings: async (patch) => {
      settings = { ...settings, ...patch };
      emit();
      return make();
    },
    setAccountKey: async () => ({ ok: false, error: 'In der Vorschau nicht verfügbar.' }),
    setProviderKey: async () => ({ ok: true, error: null }),
    importClaudeExport: async () => ({ ok: true, error: null, info: '57 Chats mit 412 Antworten importiert.' }),
    pairExtension: async (on: boolean) => ({ ok: true, error: null, code: on ? 'Demo-Kopplungscode-1234567' : undefined }),
    clearClaudeAi: async () => ({ ok: true, error: null }),
    setStatusline: async () => ({ ok: false, error: 'In der Vorschau nicht verfügbar.' }),
    syncLogin: async () => ({ ok: false, error: 'In der Vorschau nicht verfügbar.' }),
    setReviewKey: async () => ({ ok: false, error: 'In der Vorschau nicht verfügbar.' }),
    setSync: async () => ({ ok: false, error: 'In der Vorschau nicht verfügbar.' }),
    runReview: async () => make(),
    openDashboard: async () => {
      location.hash = 'dashboard';
    },
    hidePopover: async () => undefined,
    fitPopover: async () => undefined,
    quit: async () => undefined,
    checkUpdate: async () => make(),
    installUpdate: async () => undefined,
    openExternal: async (url) => void window.open(url, '_blank'),
    onState: (cb) => {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    onNavigate: () => () => {},
  };
}

export const isWeb = !window.tracker && import.meta.env.VITE_TARGET === 'web';
export const bridge: TrackerApi = window.tracker ?? (isWeb ? webBridge() : demoBridge());
export const isDemo = !window.tracker && !isWeb;
