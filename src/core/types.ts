/** Eine abgerechnete Antwort von Claude (eine Assistant-Nachricht). */
export interface UsageEntry {
  /** Zeitpunkt in ms seit Epoch */
  ts: number;
  model: string;
  project: string;
  sessionId: string;
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
  /** API-Gegenwert in USD */
  cost: number;
  /** true, wenn die Anfrage von einem Subagenten stammt */
  sidechain?: boolean;
  /** Name des Kontos, aus dem der Eintrag stammt */
  account?: string;
  /** Server-ID des Geräts, von dem der Eintrag stammt (fehlt bei eigenen Einträgen) */
  device?: string;
}

/** Was außer Tokens in einem Transkript passiert. */
export type EventKind = 'prompt' | 'interrupt' | 'command' | 'compact' | 'toolCall' | 'toolError';

export interface UsageEvent {
  ts: number;
  sessionId: string;
  project: string;
  kind: EventKind;
  /** Befehl (/clear) oder Tool-Name (Read) */
  name?: string;
  /** Länge des Prompts in Zeichen */
  len?: number;
  /** Merkmale des Prompts, siehe PromptFlag */
  flags?: number;
  sidechain?: boolean;
  /** Bei compact: automatisch oder manuell */
  trigger?: 'auto' | 'manual';
  account?: string;
  /** Server-ID des Geräts (fehlt bei eigenen Ereignissen) */
  device?: string;
}

/** Bitmaske für Prompt-Merkmale (nur lokal aus dem Text abgeleitet, der Text selbst wird nicht gespeichert). */
export const PromptFlag = {
  FileRef: 1,
  Pasted: 2,
  Correction: 4,
  Vague: 8,
  Criteria: 16,
  Image: 32,
} as const;

export interface TokenTotals {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
  total: number;
  cost: number;
  messages: number;
}

export type ModelFamily = 'opus' | 'sonnet' | 'haiku' | 'fable' | 'gpt' | 'gemini' | 'other';

export interface DayBucket {
  /** Beginn des Abschnitts als YYYY-MM-DD (lokale Zeit) */
  date: string;
  /** Tag, Woche oder Monat */
  unit?: Granularity;
  cost: number;
  tokens: number;
  byFamily: Record<ModelFamily, number>;
  byType?: { input: number; output: number; cacheWrite: number; cacheRead: number };
}

export type Granularity = 'day' | 'week' | 'month';

export interface GroupRow extends TokenTotals {
  key: string;
  lastActive: number;
}

export interface SessionRow extends TokenTotals {
  sessionId: string;
  project: string;
  start: number;
  end: number;
  mainModel: string;
  /** durchschnittlicher Kontext (Input + Cache) pro Nachricht */
  avgContext: number;
  prompts: number;
}

export interface Block {
  start: number;
  end: number;
  lastActivity: number;
  active: boolean;
  totals: TokenTotals;
  /** USD pro Stunde, nur bei aktivem Block */
  burnRate: number;
  projectedCost: number;
}

export interface Insight {
  id: string;
  tone: 'good' | 'tip' | 'warn';
  title: string;
  body: string;
  /** geschätzte Ersparnis in USD im betrachteten Zeitraum */
  saving?: number;
  /** Betrag in USD, der im Text an der Stelle {amount} eingesetzt wird */
  amount?: number;
}

/** Ein Prüfpunkt der Analyse. */
export interface Check {
  id: string;
  category: CheckCategory;
  title: string;
  status: 'good' | 'tip' | 'warn' | 'na';
  /** 0..1, fließt in den Score ein (bei 'na' ignoriert) */
  score: number;
  /** Kennzahl, z. B. "18 %" (Beträge als {amount}) */
  metric: string;
  /** Was gemessen wurde */
  detail: string;
  /** Konkrete Verbesserung */
  advice: string;
  /** Belegt durch Anthropic-Doku oder Faustregel der App */
  evidence: 'docs' | 'heuristic';
  source?: string;
  saving?: number;
  amount?: number;
}

export type CheckCategory = 'context' | 'cache' | 'model' | 'prompts' | 'steering' | 'tools' | 'spend';

export interface Efficiency {
  score: number;
  categories: { id: CheckCategory; label: string; score: number | null }[];
  checks: Check[];
  cacheHitRate: number;
  cacheSavings: number;
  avgCostPerSession: number;
  outputShare: number;
  /** wichtigste Hinweise für Popover/Übersicht */
  insights: Insight[];
}

export interface Stats {
  granularity: Granularity;
  buckets: DayBucket[];
  previous: { cost: number; tokens: number; prompts: number; sessions: number } | null;
  current: { cost: number; tokens: number; prompts: number; sessions: number; activeDays: number; days: number };
  /** [Wochentag 0=Mo][Stunde] → Kosten */
  heatmap: number[][];
  tools: { name: string; calls: number; errors: number }[];
  sessionLengths: { label: string; count: number }[];
  prompts: { count: number; avgLen: number; medianLen: number; withFileRef: number; corrections: number; interrupts: number };
  commands: { name: string; count: number }[];
  compacts: { auto: number; manual: number };
  subagentShare: number;
  firstTs: number | null;
}

export type RangePreset = 'today' | '7d' | '30d' | '90d' | 'year' | 'all' | 'custom';

export interface RangeSel {
  preset: RangePreset;
  /** YYYY-MM-DD, nur bei 'custom' */
  from?: string;
  to?: string;
}

export interface ResolvedRange {
  start: number;
  end: number;
  label: string;
  days: number;
}

export interface Snapshot {
  generatedAt: number;
  range: ResolvedRange;
  sources: string[];
  hasData: boolean;
  today: TokenTotals;
  yesterday: TokenTotals;
  totals: TokenTotals;
  /** letzte 14 Tage, unabhängig vom Zeitraum (Popover) */
  last14: DayBucket[];
  days: DayBucket[];
  models: GroupRow[];
  projects: GroupRow[];
  sessions: SessionRow[];
  currentBlock: Block | null;
  maxBlockCost: number;
  efficiency: Efficiency;
  stats: Stats;
  recap: import('./recap').Recap;
}

/** Ein Claude-Konto mit frei kombinierbaren Datenquellen. */
export interface Account {
  id: string;
  name: string;
  /** Claude-Code-Konfigurationsordner; null = Standard (~/.claude) */
  configDir: string | null;
  /** Claude-Code-Logs dieses Kontos auswerten */
  local: boolean;
  /** 5-Stunden- und Wochenlimits des Abos (Pro/Max) abrufen */
  subscription: boolean;
  /** Kosten der API-Organisation per Admin-Key abrufen */
  api: boolean;
}

export const DEFAULT_ACCOUNT: Account = { id: 'default', name: 'Standard', configDir: null, local: true, subscription: true, api: false };

/** Auslastung eines Abo-Limits in Prozent (0–100). */
export interface LimitWindow {
  pct: number;
  resetsAt: number | null;
}

export interface SubscriptionLimits {
  account: string;
  /** Name des Geräts, das die Limits gemeldet hat */
  device?: string;
  /** Server-ID dieses Geräts */
  deviceId?: string;
  plan: string | null;
  fetchedAt: number;
  fiveHour: LimitWindow | null;
  sevenDay: LimitWindow | null;
  sevenDayOpus: LimitWindow | null;
  sevenDaySonnet: LimitWindow | null;
  error: string | null;
}

export interface Settings {
  currency: 'USD' | 'EUR';
  eurRate: number;
  showCostInMenuBar: boolean;
  launchAtLogin: boolean;
  dailyBudget: number | null;
  range: RangeSel;
  extraPaths: string[];
  /** Prompt-Texte lokal auf Merkmale prüfen (Text wird nie gespeichert) */
  analyzePrompts: boolean;
  /** Daten anderer Geräte vom Server einblenden */
  showRemote: boolean;
  /** Geräteauswahl: 'all' = alle zusammen, 'this' = nur dieses Gerät, sonst Server-ID eines Geräts */
  deviceView: string;
  accounts: Account[];
  /** Ansicht auf ein Konto beschränken (Name), null = alle */
  accountFilter: string | null;
  /** Lokale Sitzungen anderer Werkzeuge auswerten */
  tools: { codex: boolean; gemini: boolean; cline?: boolean; opencode?: boolean };
  /** Cursor-Admin-API: nur Ereignisse dieser E-Mail (sonst ganzes Team) */
  cursorEmail: string | null;
  /** KI-Review über API-Key, Claude Code auf diesem Rechner oder Claude Code auf dem eigenen Server */
  reviewVia: import('./review-types').ReviewVia;
}

export const DEFAULT_SETTINGS: Settings = {
  currency: 'EUR',
  eurRate: 0.86,
  showCostInMenuBar: true,
  launchAtLogin: false,
  dailyBudget: null,
  range: { preset: '30d' },
  extraPaths: [],
  analyzePrompts: true,
  showRemote: true,
  deviceView: 'all',
  accounts: [DEFAULT_ACCOUNT],
  accountFilter: null,
  tools: { codex: true, gemini: true, cline: true, opencode: true },
  cursorEmail: null,
  reviewVia: 'local',
};

/** Andere Anbieter: lokale Werkzeuge und Organisations-APIs. */
export interface ProviderState {
  /** Gefundene Sitzungen je Werkzeug (0 = nichts gefunden oder aus) */
  codex: { enabled: boolean; sessions: number };
  gemini: { enabled: boolean; sessions: number };
  /** Cline, Roo Code, Kilo Code und OpenCode: gefundene Aufgaben bzw. Sitzungen je Tool */
  cline?: { enabled: boolean; found: Record<string, number> };
  opencode?: { enabled: boolean; sessions: number; note: string | null };
  openai: { keyConfigured: boolean; error: string | null; fetchedAt: number | null };
  cursor: { keyConfigured: boolean; error: string | null; fetchedAt: number | null; email: string | null };
  /** claude.ai-Chats aus Export und Browser-Erweiterung (Tokens geschätzt) */
  claudeAi: { answers: number; conversations: number; importedAt: number | null; lastLive: number | null; paired: boolean; bySite?: Record<string, number> };
}

export interface ApiSnapshot {
  configured: boolean;
  fetchedAt: number | null;
  error: string | null;
  loading: boolean;
  range: TokenTotals;
  days: DayBucket[];
  models: GroupRow[];
  cacheHitRate: number;
}

/** Abgleich mit dem eigenen Server (Adresse trägt jeder selbst ein). */
export interface SyncState {
  configured: boolean;
  url: string | null;
  /** Name dieses Geräts laut Server */
  device: string | null;
  lastSync: number | null;
  error: string | null;
  /** Einträge, die von anderen Geräten stammen */
  remoteEntries: number;
  /** Server-ID dieses Geräts (null = unbekannt oder Web) */
  deviceId?: string | null;
  /** Alle Geräte auf dem Server (auch dieses) */
  devices?: import('./devices').DeviceOption[];
  /** Geltende Geräteauswahl, siehe Settings.deviceView */
  view?: string;
}

export const DEFAULT_SYNC_URL = '';

export interface AccountState {
  id: string;
  name: string;
  keyConfigured: boolean;
  /** Statuszeile von Claude Code liefert die Abo-Limits */
  statusline: boolean;
}

export interface AppState {
  /** Abo-Limits aller Konten (auch von anderen Geräten) */
  limits: SubscriptionLimits[];
  /** Kontonamen, die in den Daten vorkommen (für den Filter) */
  accountNames: string[];
  accountKeys: AccountState[];
  /** Zum Formatieren: Beträge im Zustand sind schon in der Anzeige-Währung (eurRate ist dann 1). */
  money: Pick<Settings, 'currency' | 'eurRate'>;
  /** Für Beträge, die heute in USD anfallen (z. B. KI-Review): aktueller Kurs */
  moneyNow: Pick<Settings, 'currency' | 'eurRate'>;
  /** Herkunft der Kurse, z. B. „EZB-Tageskurse, Stand 9.12.2026“ */
  fxInfo: string | null;
  local: Snapshot;
  sync: SyncState;
  api: ApiSnapshot;
  review: import('./review-types').ReviewState;
  update: import('./update').UpdateState;
  providers: ProviderState;
  settings: Settings;
  platform: string;
  version: string;
}
