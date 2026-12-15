import {
  app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, screen, shell, Tray,
} from 'electron';
import { existsSync, promises as fs, watch } from 'node:fs';
import path from 'node:path';
import { buildApiSnapshot, buildSnapshot, emptyApiSnapshot, firstTimestamp } from '../src/core/aggregate';
import { formatMoney } from '../src/core/format';
import { entryId, eventId, mergeUnique } from '../src/core/ids';
import { updateFx, type FxTable } from '../src/core/fx';
import { moneyState } from '../src/core/money';
import { resolveRange } from '../src/core/range';
import type { PromptReview, ReviewState } from '../src/core/review-types';
import { DEFAULT_ACCOUNT, type Account, type ApiSnapshot, type AppState, type RangeSel, type Settings, type Snapshot, type SubscriptionLimits, type UsageEntry, type UsageEvent } from '../src/core/types';
import { fetchApiUsage, testAdminKey } from './api';
import { fetchOpenAiUsage, testOpenAiKey } from './openai';
import { fetchCursorUsage, testCursorKey } from './cursor';
import { ToolStore, toolRoots } from './tools';
import { ExtraToolStore, opencodeDir } from './more-tools';
import { check as checkUpdate, initUpdates, installNow, updateState } from './updates';
import { accountRoots, LogStore } from './logs';
import { connect as connectStatusline, disconnect as disconnectStatusline, initStatusline, isConnected, readLimits, statuslineDir } from './statusline';
import { estimate, runReview, sample, testApiKey } from './review';
import { claudeStatus, reviewViaClaudeCode } from '../src/core/claude-code';
import type { ReviewVia } from '../src/core/review-types';
import { SyncClient } from './sync';
import { loginViaBrowser } from './connect';
import { normalizeServerUrl } from '../src/core/server-url';
import { CODEX_ACCOUNT } from '../src/core/codex';
import { CHAT_ACCOUNTS } from '../src/core/claude-ai';
import { ChatStore, newPairCode, startChatReceiver } from './claude-ai';
import { deviceLabel, effectiveView, limitsByDevice, selectByDevice, type DeviceView } from '../src/core/devices';
import { loadFx, saveFx, loadKey, loadReview, loadSettings, saveKey, saveReview, saveSettings } from './settings';

const isMac = process.platform === 'darwin';
const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const LOCAL_INTERVAL = 15_000;
const API_INTERVAL = 30 * 60_000;
const SYNC_INTERVAL = 2 * 60_000;

let tray: Tray | null = null;
let popover: BrowserWindow | null = null;
let dashboard: BrowserWindow | null = null;
/** Höhe, die der Popover-Inhalt braucht (vom Renderer gemeldet), damit unten nichts verdeckt wird. */
const POPOVER_WIDTH = 360;
const POPOVER_MIN_HEIGHT = 320;
let popoverHeight = 620;
let settings: Settings;
/** Admin-Keys je Konto-ID */
const adminKeys = new Map<string, string>();
let limits: SubscriptionLimits[] = [];
const statuslineOn = new Map<string, boolean>();
const LIMITS_INTERVAL = 60_000;
let apiKey: string | null = null;
const store = new LogStore();
const tools = new ToolStore();
const extraTools = new ExtraToolStore();
const chats = new ChatStore(() => app.getPath('userData'), () => { rebuildLocal(); broadcast(); });
let chatPair: string | null = null;
let chatReceiver: import('node:http').Server | null = null;
let openaiKey: string | null = null;
let openaiState = { error: null as string | null, fetchedAt: null as number | null };
let cursorKey: string | null = null;
let cursorEntries: UsageEntry[] = [];
let cursorState = { error: null as string | null, fetchedAt: null as number | null };
const CURSOR_INTERVAL = 60 * 60_000;
const sync = new SyncClient();
let apiEntries: UsageEntry[] = [];
let review: ReviewState = { keyConfigured: false, via: 'local', ready: false, hint: null, estimate: null, preview: [], last: null, running: false, error: null };
/** Zuletzt geprüfter Zustand von Claude Code (lokal) und vom Server-Review */
let localClaude: { found: boolean; loggedIn: boolean } | null = null;
let serverReview: { enabled: boolean; left: number; error?: string } | null = null;
let local: Snapshot;
let api: ApiSnapshot;
let budgetNotifiedFor = '';
let fx: FxTable | null = null;
let fxCheckedAt = 0;
const FX_INTERVAL = 6 * 3_600_000;
let scanning = false;

// Umbenennung (früher „Claude Usage Tracker“): vorhandene Einstellungen, Konten und Sync-Stand weiter nutzen
{
  const legacy = path.join(app.getPath('appData'), 'Claude Usage Tracker');
  if (existsSync(legacy)) app.setPath('userData', legacy);
}
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => openDashboard());

function resource(...p: string[]) {
  return app.isPackaged ? path.join(process.resourcesPath, ...p) : path.join(__dirname, '..', 'build', ...p);
}

function loadRenderer(win: BrowserWindow, view: 'popover' | 'dashboard') {
  if (DEV_URL) void win.loadURL(`${DEV_URL}#${view}`);
  else void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash: view });
}

const webPreferences = () => ({
  preload: path.join(__dirname, 'preload.cjs'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
});

function createPopover() {
  popover = new BrowserWindow({
    width: POPOVER_WIDTH,
    height: popoverHeight,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    transparent: isMac,
    vibrancy: isMac ? 'popover' : undefined,
    visualEffectState: 'active',
    backgroundColor: isMac ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#ffffff',
    roundedCorners: true,
    webPreferences: webPreferences(),
  });
  popover.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  loadRenderer(popover, 'popover');
  popover.on('blur', () => {
    if (!popover?.webContents.isDevToolsOpened()) popover?.hide();
  });
}

function placePopover() {
  if (!popover || !tray) return;
  const t = tray.getBounds();
  const width = POPOVER_WIDTH;
  const display = screen.getDisplayNearestPoint({ x: t.x, y: t.y });
  const wa = display.workArea;
  // Nie höher als der freie Bildschirm, sonst wird der Fuß vom Dock/der Taskleiste verdeckt.
  const height = Math.max(POPOVER_MIN_HEIGHT, Math.min(popoverHeight, wa.height - 16));
  let x = Math.round(t.x + t.width / 2 - width / 2);
  // macOS: unter der Menüleiste. Windows: über der Taskleiste (oder darunter, falls oben).
  let y = isMac ? Math.round(t.y + t.height + 4) : t.y > wa.y + wa.height / 2 ? Math.round(t.y - height - 8) : Math.round(t.y + t.height + 8);
  if (!t.width) {
    // Manche Linux/Windows-Setups liefern keine Tray-Position.
    x = wa.x + wa.width - width - 12;
    y = wa.y + wa.height - height - 12;
  }
  x = Math.min(Math.max(x, wa.x + 8), wa.x + wa.width - width - 8);
  y = Math.min(Math.max(y, wa.y + 4), wa.y + wa.height - height - 4);
  popover.setBounds({ x, y, width, height }, false);
}

function togglePopover() {
  if (!popover || !tray) return;
  if (popover.isVisible()) {
    popover.hide();
    return;
  }
  placePopover();
  popover.show();
  popover.focus();
  void refreshLocal();
}

function openDashboard(view?: string) {
  if (dashboard && !dashboard.isDestroyed()) {
    if (view) dashboard.webContents.send('navigate', view);
    dashboard.show();
    dashboard.focus();
    return;
  }
  dashboard = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'AI Usage Analytics',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 18 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#111113' : '#f7f7f8',
    autoHideMenuBar: true,
    webPreferences: webPreferences(),
  });
  loadRenderer(dashboard, 'dashboard');
  dashboard.once('ready-to-show', () => {
    dashboard?.show();
    if (view) dashboard?.webContents.send('navigate', view);
  });
  if (isMac) void app.dock?.show();
  dashboard.on('closed', () => {
    dashboard = null;
    if (isMac) app.dock?.hide();
  });
}

function createTray() {
  const img = nativeImage.createFromPath(resource('tray', isMac ? 'trayTemplate.png' : 'tray.png'));
  if (isMac) img.setTemplateImage(true);
  tray = new Tray(img);
  tray.setToolTip('AI Usage Analytics');
  tray.on('click', togglePopover);
  tray.on('right-click', () => {
    tray?.popUpContextMenu(
      Menu.buildFromTemplate([
        { label: 'Dashboard öffnen', click: () => openDashboard() },
        { label: 'Jetzt aktualisieren', click: () => void refreshAll() },
        { type: 'separator' },
        { label: 'Einstellungen …', click: () => openDashboard('settings') },
        { type: 'separator' },
        { label: 'Beenden', role: 'quit' },
      ]),
    );
  });
}

function money() {
  return moneyState(settings, fx ?? sync.remoteFx);
}

const apiAccounts = () => settings.accounts.filter((a) => a.api && adminKeys.has(a.id));
const hasApi = () => apiAccounts().length > 0 || !!openaiKey;

/** Alles, was dieses Gerät selbst erfasst: Claude Code, Codex, Gemini CLI und Cursor. */
function ownEntries(): UsageEntry[] {
  if (!tools.entries.length && !extraTools.entries.length && !cursorEntries.length && !chats.entries.length) return store.entries;
  return [...store.entries, ...tools.entries, ...extraTools.entries, ...cursorEntries, ...chats.entries].sort((a, b) => a.ts - b.ts);
}
function ownEvents(): UsageEvent[] {
  if (!tools.events.length && !extraTools.events.length && !chats.events.length) return store.events;
  return [...store.events, ...tools.events, ...extraTools.events, ...chats.events].sort((a, b) => a.ts - b.ts);
}

/** Ansicht auf ein Konto beschränken. */
function byAccount<T extends { account?: string }>(list: T[]): T[] {
  const f = settings.accountFilter;
  return f ? list.filter((e) => (e.account || settings.accounts[0]?.name) === f) : list;
}

/** Geltende Geräteauswahl: alle zusammen, nur dieses Gerät oder ein bestimmtes anderes Gerät. */
function deviceView(): DeviceView {
  return effectiveView(settings.deviceView, settings.showRemote, sync.devices, sync.state().deviceId ?? null);
}

function accountNames(): string[] {
  const names = new Set(settings.accounts.map((a) => a.name));
  for (const e of tools.entries) if (e.account) names.add(e.account);
  for (const a of Object.keys(extraTools.found)) names.add(a);
  if (cursorEntries.length) names.add(cursorEntries[0]!.account!);
  for (const a of CHAT_ACCOUNTS) if (chats.entries.some((e) => e.account === a)) names.add(a);
  for (const e of sync.remoteEntries) if (e.account) names.add(e.account);
  for (const l of sync.remoteLimits) names.add(l.account);
  return [...names];
}

function apiView() {
  return buildApiSnapshot(byAccount(apiEntries), settings.range, Date.now(), money().opts);
}

/** ChatGPT-Planlimits aus den Codex-Sitzungen, wie ein Abo-Konto dargestellt. */
function codexLimits(): SubscriptionLimits[] {
  const c = tools.codexLimits;
  if (!c) return [];
  const plan = c.plan ? `ChatGPT ${c.plan.charAt(0).toUpperCase()}${c.plan.slice(1)}` : 'ChatGPT';
  return [{ account: CODEX_ACCOUNT, plan, fetchedAt: c.at, fiveHour: c.fiveHour, sevenDay: c.sevenDay, sevenDayOpus: null, sevenDaySonnet: null, error: null }];
}

function state(): AppState {
  const m = money();
  const sy = sync.state();
  const own = [...limits, ...codexLimits()];
  const allLimits = limitsByDevice(own, sync.remoteLimits, deviceView(), sync.devices, sy.device);
  return {
    limits: settings.accountFilter ? allLimits.filter((l) => l.account === settings.accountFilter) : allLimits,
    accountNames: accountNames(),
    accountKeys: settings.accounts.map((a) => ({ id: a.id, name: a.name, keyConfigured: adminKeys.has(a.id), statusline: statuslineOn.get(a.id) ?? false })),
    money: m.money, moneyNow: m.moneyNow, fxInfo: m.fxInfo, local, sync: { ...sy, view: deviceView() }, api, review: reviewState(), update: updateState(),
    providers: {
      codex: { enabled: settings.tools.codex, sessions: tools.found.codex },
      gemini: { enabled: settings.tools.gemini, sessions: tools.found.gemini },
      cline: { enabled: settings.tools.cline !== false, found: Object.fromEntries(Object.entries(extraTools.found).filter(([k]) => k !== 'OpenCode')) },
      opencode: { enabled: settings.tools.opencode !== false, sessions: extraTools.found.OpenCode ?? 0, note: extraTools.notes[0] ?? null },
      openai: { keyConfigured: !!openaiKey, ...openaiState },
      cursor: { keyConfigured: !!cursorKey, ...cursorState, email: settings.cursorEmail },
      claudeAi: { ...chats.info(), paired: !!chatPair },
    },
    settings, platform: process.platform, version: app.getVersion() };
}

function broadcast() {
  for (const w of [popover, dashboard]) if (w && !w.isDestroyed()) w.webContents.send('state', state());
  updateTray();
}

function updateTray() {
  if (!tray) return;
  const today = formatMoney(local.today.cost, money().money);
  const tip = `Claude heute: ${today} · ${Math.round(local.today.total / 1000).toLocaleString('de-DE')}k Tokens`;
  tray.setToolTip(tip);
  if (isMac) tray.setTitle(settings.showCostInMenuBar && local.hasData ? ` ${today}` : '', { fontType: 'monospacedDigit' });
}

function rebuildLocal() {
  const view = deviceView();
  const remote = view !== 'this' && sync.remoteEntries.length > 0;
  // Gleiche Einträge auf mehreren Geräten (z. B. geteilter Claude-Ordner) zählen nur einmal
  const entries = byAccount(selectByDevice(ownEntries(), sync.remoteEntries, view, (a, b) => mergeUnique(a, b, entryId).sort((x, y) => x.ts - y.ts)));
  const events = byAccount(selectByDevice(ownEvents(), sync.remoteEvents, view, (a, b) => mergeUnique(a, b, eventId).sort((x, y) => x.ts - y.ts)));
  const ownShown = view === 'all' || view === 'this';
  const extra = [
    ...(tools.found.codex ? toolRoots('codex').slice(0, 1) : []),
    ...(tools.found.gemini ? toolRoots('gemini') : []),
    ...Object.keys(extraTools.found).filter((k) => k !== 'OpenCode').map((k) => `${k} (VS-Code-Erweiterung)`),
    ...(extraTools.found.OpenCode ? [opencodeDir()] : []),
    ...(cursorEntries.length ? ['Cursor-Admin-API'] : []),
  ];
  const remoteLabel = view === 'all' ? 'andere Geräte' : deviceLabel(view, sync.devices, null);
  const sources = [...(ownShown ? [...store.activeRoots, ...extra] : []), ...(remote ? [`${sync.state().url} (${remoteLabel})`] : [])];
  local = buildSnapshot(entries, events, settings.range, Date.now(), sources, money().opts);
}

/** Lädt fehlende EZB-Tageskurse (höchstens alle 6 Stunden). */
async function refreshFx(force = false) {
  if (settings.currency !== 'EUR') return;
  if (!force && Date.now() - fxCheckedAt < FX_INTERVAL) return;
  fxCheckedAt = Date.now();
  try {
    const next = await updateFx(fx ?? {}, firstTimestamp([...ownEntries(), ...sync.remoteEntries, ...apiEntries]), Date.now());
    if (next !== fx && Object.keys(next).length !== Object.keys(fx ?? {}).length) {
      fx = next;
      await saveFx(fx);
      rebuildLocal();
      if (hasApi()) api = { ...api, ...apiView() };
      broadcast();
    }
  } catch (err) {
    console.error('Wechselkurse', err);
  }
}

async function runSync() {
  if (!sync.configured) return;
  const changed = await sync.run(ownEntries(), ownEvents());
  if (changed) rebuildLocal();
  broadcast();
}

/** Die Prompts, die ein KI-Review senden würde (Zeitraum wie im Dashboard). */
function reviewSample(): string[] {
  if (!settings.analyzePrompts) return [];
  const r = resolveRange(settings.range, Date.now(), firstTimestamp(store.entries));
  return sample(store.recentPrompts(r.start, r.end, 200));
}

function viaStatus(via: ReviewVia): { ready: boolean; hint: string | null } {
  if (via === 'api') return { ready: !!apiKey, hint: apiKey ? 'API-Key ist eingerichtet. Jedes Review kostet ein paar Cent.' : 'Trag unten einen API-Key ein.' };
  if (via === 'local') {
    if (!localClaude) return { ready: false, hint: 'Prüfe Claude Code …' };
    if (!localClaude.found) return { ready: false, hint: 'Claude Code ist auf diesem Rechner nicht installiert.' };
    return localClaude.loggedIn
      ? { ready: true, hint: 'Claude Code ist angemeldet. Das Review läuft über dein Claude-Abo, ohne Extrakosten.' }
      : { ready: false, hint: 'Claude Code ist nicht angemeldet. Einmal `claude` starten und anmelden.' };
  }
  if (!sync.configured) return { ready: false, hint: 'Verbinde zuerst unter Synchronisieren deinen Server.' };
  if (!serverReview) return { ready: false, hint: 'Prüfe den Server …' };
  if (serverReview.error) return { ready: false, hint: serverReview.error };
  if (!serverReview.enabled) return { ready: false, hint: 'Auf deinem Server ist das KI-Review aus (REVIEW_VIA_CLAUDE=1, siehe README).' };
  return serverReview.left > 0
    ? { ready: true, hint: `Dein Server führt das Review mit Claude Code über dein Abo aus. Heute noch ${serverReview.left} möglich.` }
    : { ready: false, hint: 'Tageslimit deines Servers erreicht.' };
}

function reviewState(): ReviewState {
  const via = settings.reviewVia;
  const st = viaStatus(via);
  const preview = st.ready ? reviewSample() : [];
  const est = preview.length ? estimate(preview) : null;
  return { ...review, via, ...st, keyConfigured: !!apiKey, preview, estimate: est && via !== 'api' ? { ...est, costUsd: 0 } : est };
}

/** Prüft den gewählten Review-Weg (Claude Code lokal bzw. Server). */
async function refreshReviewStatus() {
  if (settings.reviewVia === 'local') localClaude = await claudeStatus().catch(() => ({ found: false, loggedIn: false }));
  if (settings.reviewVia === 'server') {
    serverReview = sync.configured
      ? await sync.reviewStatus().catch((err) => ({ enabled: false, left: 0, error: `Server nicht erreichbar: ${err instanceof Error ? err.message : String(err)}` }))
      : null;
  }
  broadcast();
}

async function refreshLocal() {
  if (scanning) return;
  scanning = true;
  try {
    await store.scan(accountRoots(settings.accounts, settings.extraPaths));
    await tools.scan(settings.tools);
    await extraTools.scan({ cline: settings.tools.cline !== false, opencode: settings.tools.opencode !== false });
    rebuildLocal();
    checkBudget();
    broadcast();
  } catch (err) {
    console.error('Scan fehlgeschlagen', err);
  } finally {
    scanning = false;
  }
}

async function refreshApi() {
  const accs = apiAccounts();
  if (!accs.length && !openaiKey) {
    apiEntries = [];
    api = emptyApiSnapshot(settings.range, Date.now());
    broadcast();
    return;
  }
  api = { ...api, configured: true, loading: true };
  broadcast();
  const errors: string[] = [];
  const all: UsageEntry[] = [];
  await Promise.all(
    accs.map(async (a) => {
      try {
        const rows = await fetchApiUsage(adminKeys.get(a.id)!, apiDays(settings.range));
        for (const r of rows) all.push({ ...r, account: a.name });
      } catch (err) {
        errors.push(`${a.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }),
  );
  if (openaiKey) {
    try {
      all.push(...(await fetchOpenAiUsage(openaiKey, apiDays(settings.range))));
      openaiState = { error: null, fetchedAt: Date.now() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      openaiState = { ...openaiState, error: msg };
      errors.push(`OpenAI: ${msg}`);
    }
  }
  apiEntries = all.sort((x, y) => x.ts - y.ts);
  api = { configured: true, fetchedAt: Date.now(), error: errors.length ? errors.join(' · ') : null, loading: false, ...apiView() };
  broadcast();
}

/** Nutzung des Cursor-Teams (Admin-API), höchstens stündlich. */
async function refreshCursor() {
  if (!cursorKey) {
    if (cursorEntries.length) {
      cursorEntries = [];
      rebuildLocal();
      broadcast();
    }
    return;
  }
  try {
    cursorEntries = await fetchCursorUsage(cursorKey, apiDays(settings.range), settings.cursorEmail);
    cursorState = { error: null, fetchedAt: Date.now() };
  } catch (err) {
    cursorState = { ...cursorState, error: err instanceof Error ? err.message : String(err) };
  }
  rebuildLocal();
  broadcast();
}

/** Abo-Limits aller Konten mit Abo-Quelle, aus der Statuszeile von Claude Code. */
async function refreshLimits() {
  const accs = settings.accounts.filter((a) => a.subscription);
  await Promise.all(settings.accounts.map(async (a) => statuslineOn.set(a.id, await isConnected(a))));
  limits = await Promise.all(accs.map((a) => readLimits(a)));
  if (sync.configured) void sync.pushLimits([...limits, ...codexLimits()]);
  broadcast();
}

/** Neue Werte aus Claude Code sofort anzeigen. */
function watchStatusline() {
  let timer: NodeJS.Timeout | null = null;
  const dir = statuslineDir();
  void fs.mkdir(dir, { recursive: true }).then(() => {
    try {
      watch(dir, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void refreshLimits(), 500);
      });
    } catch {
      /* Intervall reicht dann */
    }
  });
}

/** Wie viele Tage die API abfragen soll (höchstens 365, mindestens 31). */
function apiDays(sel: RangeSel): number {
  const r = resolveRange(sel, Date.now(), firstTimestamp(ownEntries()));
  return Math.min(365, Math.max(31, Math.ceil((Date.now() - r.start) / 86_400_000) + 1));
}

function refreshAll() {
  return Promise.all([refreshLocal(), refreshApi()]);
}

function checkBudget() {
  const b = settings.dailyBudget;
  if (!b || !Notification.isSupported()) return;
  const day = new Date().toDateString();
  const costInCurrency = local.today.cost; // schon in der Anzeige-Währung
  if (costInCurrency >= b && budgetNotifiedFor !== day) {
    budgetNotifiedFor = day;
    new Notification({
      title: 'Tagesbudget erreicht',
      body: `Heute ${formatMoney(local.today.cost, money().money)} von ${formatMoney(b, money().money)}.`,
    }).show();
  }
}

function registerIpc() {
  ipcMain.handle('state:get', () => state());
  ipcMain.handle('state:refresh', () => refreshAll().then(state));
  ipcMain.handle('settings:set', async (_e, patch: Partial<Settings>) => {
    const oldApiDays = apiDays(settings.range);
    const analyzeChanged = patch.analyzePrompts !== undefined && patch.analyzePrompts !== settings.analyzePrompts;
    settings = { ...settings, ...sanitize(patch) };
    await saveSettings(settings);
    if (patch.launchAtLogin !== undefined) app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin, args: ['--hidden'] });
    if (analyzeChanged) store.reset(settings.analyzePrompts);
    rebuildLocal();
    if (hasApi()) api = { ...api, ...apiView() };
    broadcast();
    if (patch.accounts) {
      store.reset(settings.analyzePrompts);
      void refreshLocal();
      void refreshLimits();
      void refreshApi();
    }
    if (patch.currency === 'EUR') void refreshFx(true);
    if (hasApi() && apiDays(settings.range) > oldApiDays) void refreshApi();
    if (patch.extraPaths || analyzeChanged || patch.tools) void refreshLocal();
    if (patch.cursorEmail !== undefined) void refreshCursor();
    if (patch.reviewVia) void refreshReviewStatus();
    return state();
  });
  ipcMain.handle('reviewkey:set', async (_e, key: string | null) => {
    if (key) {
      const problem = await testApiKey(key.trim());
      if (problem) return { ok: false, error: problem };
    }
    await saveKey('api', key ? key.trim() : null);
    apiKey = key ? key.trim() : null;
    broadcast();
    return { ok: true, error: null };
  });
  ipcMain.handle('review:run', async () => {
    const via = settings.reviewVia;
    if (!viaStatus(via).ready || review.running) return state();
    const prompts = reviewSample();
    if (!prompts.length) {
      review = { ...review, error: 'Im gewählten Zeitraum gibt es keine Prompts für ein Review.' };
      broadcast();
      return state();
    }
    review = { ...review, running: true, error: null };
    broadcast();
    try {
      let result: PromptReview;
      if (via === 'api') result = { ...(await runReview(apiKey!, prompts)), via };
      else {
        const r = via === 'local' ? await reviewViaClaudeCode(prompts) : await sync.runRemoteReview(prompts);
        // Über das Abo fallen keine Extrakosten an
        result = { createdAt: Date.now(), via, model: r.model, prompts: prompts.length, costUsd: 0, ...r.output };
      }
      review = { ...review, running: false, last: result };
      await saveReview(result);
      void sync.pushReview(result);
    } catch (err) {
      review = { ...review, running: false, error: err instanceof Error ? err.message : String(err) };
    }
    if (via !== 'api') void refreshReviewStatus();
    broadcast();
    return state();
  });
  ipcMain.handle('sync:set', async (_e, url: string | null, token: string | null) => {
    try {
      if (url && token) {
        await sync.connect(url.trim(), token.trim());
        void refreshReviewStatus();
        try {
          await saveKey('sync', token.trim());
        } catch (err) {
          await sync.disconnect();
          throw err;
        }
        void runSync().then(() => (review.last ? sync.pushReview(review.last) : undefined));
      } else {
        await sync.disconnect();
        await saveKey('sync', null);
        rebuildLocal();
      }
      broadcast();
      return { ok: true, error: null };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('sync:login', async (_e, url: string) => {
    try {
      const base = new URL(normalizeServerUrl(url));
      await sync.probe(base.origin); // erst prüfen, ob der Server erreichbar ist, dann den Browser öffnen
      const token = await loginViaBrowser(base.origin);
      await sync.connect(base.origin, token);
      void refreshReviewStatus();
      try {
        await saveKey('sync', token);
      } catch (err) {
        await sync.disconnect();
        throw err;
      }
      void runSync().then(() => (review.last ? sync.pushReview(review.last) : undefined));
      void refreshLimits();
      broadcast();
      dashboard?.show();
      return { ok: true, error: null };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('account:statusline', async (_e, id: string, on: boolean) => {
    const a = settings.accounts.find((x) => x.id === id);
    if (!a) return { ok: false, error: 'Konto nicht gefunden.' };
    try {
      if (on) await connectStatusline(a);
      else await disconnectStatusline(a);
      await refreshLimits();
      return { ok: true, error: null };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('account:key', async (_e, id: string, key: string | null) => {
    const acc = settings.accounts.find((a) => a.id === id);
    if (!acc) return { ok: false, error: 'Konto nicht gefunden.' };
    if (key) {
      const problem = await testAdminKey(key.trim());
      if (problem) return { ok: false, error: problem };
    }
    await saveKey(`admin-${id}`, key ? key.trim() : null);
    if (key) adminKeys.set(id, key.trim());
    else adminKeys.delete(id);
    if (key && !acc.api) {
      settings = { ...settings, accounts: settings.accounts.map((a) => (a.id === id ? { ...a, api: true } : a)) };
      await saveSettings(settings);
    }
    void refreshApi();
    return { ok: true, error: null };
  });
  ipcMain.handle('window:dashboard', (_e, view?: string) => {
    popover?.hide();
    openDashboard(view);
  });
  ipcMain.handle('window:hidePopover', () => popover?.hide());
  ipcMain.handle('window:fitPopover', (_e, height: unknown) => {
    if (typeof height !== 'number' || !Number.isFinite(height)) return;
    const next = Math.round(Math.min(Math.max(height, POPOVER_MIN_HEIGHT), 1200));
    if (next === popoverHeight) return;
    popoverHeight = next;
    if (popover?.isVisible()) placePopover();
  });
  ipcMain.handle('app:quit', () => app.quit());
  ipcMain.handle('chat:import', async () => {
    try {
      const pick = await dialog.showOpenDialog({ title: 'Export von claude.ai oder ChatGPT wählen', properties: ['openFile'], filters: [{ name: 'Chat-Export', extensions: ['zip', 'json'] }] });
      if (pick.canceled || !pick.filePaths[0]) return { ok: false, error: null };
      const r = await chats.importFile(pick.filePaths[0]);
      void runSync();
      return { ok: true, error: null, info: `${r.source}: ${r.conversations} Chats mit ${r.answers} Antworten importiert.` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('chat:pair', async (_e, on: boolean) => {
    try {
      chatPair = on ? newPairCode() : null;
      await saveKey('chatpair', chatPair);
      if (chatPair && !chatReceiver) chatReceiver = startChatReceiver(chats, () => chatPair);
      if (!chatPair && chatReceiver) { chatReceiver.close(); chatReceiver = null; }
      broadcast();
      return { ok: true, error: null, code: chatPair ?? undefined };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('chat:clear', async () => {
    await chats.clear();
    return { ok: true, error: null };
  });
  ipcMain.handle('provider:key', async (_e, provider: 'openai' | 'cursor', key: string | null) => {
    const k = key?.trim() || null;
    if (k) {
      const problem = provider === 'openai' ? await testOpenAiKey(k) : await testCursorKey(k);
      if (problem) return { ok: false, error: problem };
    }
    try {
      await saveKey(provider, k);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    if (provider === 'openai') {
      openaiKey = k;
      openaiState = { error: null, fetchedAt: null };
      void refreshApi();
    } else {
      cursorKey = k;
      cursorState = { error: null, fetchedAt: null };
      void refreshCursor();
    }
    broadcast();
    return { ok: true, error: null };
  });
  ipcMain.handle('update:check', () => checkUpdate().then(state));
  ipcMain.handle('update:install', () => installNow());
  ipcMain.handle('shell:open', (_e, url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
  });
}

function sanitize(p: Partial<Settings>): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (p.currency === 'USD' || p.currency === 'EUR') out.currency = p.currency;
  if (typeof p.eurRate === 'number' && p.eurRate > 0 && p.eurRate < 10) out.eurRate = p.eurRate;
  if (typeof p.showCostInMenuBar === 'boolean') out.showCostInMenuBar = p.showCostInMenuBar;
  if (typeof p.launchAtLogin === 'boolean') out.launchAtLogin = p.launchAtLogin;
  if (p.dailyBudget === null || (typeof p.dailyBudget === 'number' && p.dailyBudget > 0)) out.dailyBudget = p.dailyBudget;
  if (p.range && ['today', '7d', '30d', '90d', 'year', 'all', 'custom'].includes(p.range.preset)) {
    const ok = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
    out.range = p.range.preset === 'custom' ? { preset: 'custom', from: ok(p.range.from), to: ok(p.range.to) } : { preset: p.range.preset };
  }
  if (typeof p.analyzePrompts === 'boolean') out.analyzePrompts = p.analyzePrompts;
  if (typeof p.showRemote === 'boolean') out.showRemote = p.showRemote;
  if (typeof p.deviceView === 'string' && /^[a-z0-9]{1,40}$/i.test(p.deviceView)) out.deviceView = p.deviceView;
  if (Array.isArray(p.accounts)) {
    const seen = new Set<string>();
    const accs: Account[] = [];
    for (const a of p.accounts.slice(0, 12)) {
      if (!a || typeof a.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(a.id) || typeof a.name !== 'string') continue;
      const name = a.name.trim().slice(0, 40) || 'Konto';
      if (seen.has(name)) continue;
      seen.add(name);
      accs.push({ id: a.id, name, configDir: typeof a.configDir === 'string' && a.configDir.trim() ? a.configDir.trim() : null, local: !!a.local, subscription: !!a.subscription, api: !!a.api });
    }
    if (accs.length) out.accounts = accs;
  }
  if (p.accountFilter === null || typeof p.accountFilter === 'string') out.accountFilter = p.accountFilter;
  if (Array.isArray(p.extraPaths)) out.extraPaths = p.extraPaths.filter((x) => typeof x === 'string').slice(0, 10);
  if (p.reviewVia === 'api' || p.reviewVia === 'local' || p.reviewVia === 'server') out.reviewVia = p.reviewVia;
  if (p.tools && typeof p.tools === 'object') out.tools = { codex: p.tools.codex !== false, gemini: p.tools.gemini !== false, cline: p.tools.cline !== false, opencode: p.tools.opencode !== false };
  if (p.cursorEmail === null || (typeof p.cursorEmail === 'string' && p.cursorEmail.length < 200)) out.cursorEmail = p.cursorEmail?.trim() || null;
  return out;
}

app.whenReady().then(async () => {
  // Netzwerk über Chromium statt Node: nutzt System-Proxy und das Zertifikatslager des Betriebssystems
  // (wichtig unter Windows mit Virenscannern oder Firmen-Proxys, sonst nur "fetch failed").
  globalThis.fetch = net.fetch as unknown as typeof fetch;
  if (isMac) app.dock?.hide();
  settings = await loadSettings();
  await chats.load();
  chatPair = await loadKey('chatpair');
  if (chatPair) chatReceiver = startChatReceiver(chats, () => chatPair);
  // Frühere Versionen hatten einen einzigen Admin-Key: er gehört jetzt zum ersten Konto.
  const legacy = await loadKey('admin');
  if (legacy) {
    const first = settings.accounts[0] ?? DEFAULT_ACCOUNT;
    await saveKey(`admin-${first.id}`, legacy).catch(() => undefined);
    await saveKey('admin', null).catch(() => undefined);
    settings = { ...settings, accounts: settings.accounts.map((a, i) => (i === 0 ? { ...a, api: true } : a)) };
    await saveSettings(settings);
  }
  for (const a of settings.accounts) {
    const k = await loadKey(`admin-${a.id}`);
    if (k) adminKeys.set(a.id, k);
  }
  apiKey = await loadKey('api');
  openaiKey = await loadKey('openai');
  cursorKey = await loadKey('cursor');
  review = { ...review, last: await loadReview<PromptReview>() };
  await sync.load(await loadKey('sync'));
  fx = await loadFx();
  store.reset(settings.analyzePrompts);
  local = buildSnapshot([], [], settings.range, Date.now(), []);
  api = emptyApiSnapshot(settings.range, Date.now());
  registerIpc();
  createTray();
  createPopover();
  initUpdates(broadcast);
  await refreshLocal();
  void refreshApi();
  void refreshCursor();
  void refreshReviewStatus();
  void refreshFx();
  void refreshLimits();
  setInterval(() => void refreshFx(), 30 * 60_000);
  setInterval(() => void refreshLimits(), LIMITS_INTERVAL);
  setInterval(() => void refreshLocal(), LOCAL_INTERVAL);
  setInterval(() => void refreshApi(), API_INTERVAL);
  setInterval(() => void refreshCursor(), CURSOR_INTERVAL);
  setInterval(() => void refreshReviewStatus(), 10 * 60_000);
  void runSync();
  setInterval(() => void runSync(), SYNC_INTERVAL);
  // Von Hand gestartet (nicht beim Anmelden): Dashboard zeigen, sonst sieht man nur das kleine Symbol in der Menüleiste
  // und glaubt, die App sei nicht gestartet.
  const atLogin = isMac ? app.getLoginItemSettings().wasOpenedAtLogin : process.argv.includes('--hidden');
  if (process.env.CUT_OPEN_DASHBOARD || !atLogin) openDashboard();
});

// Die App lebt in der Menüleiste weiter, wenn das Dashboard geschlossen wird.
app.on('window-all-closed', () => {});
