import { useState, type ReactNode } from 'react';
import type { AppState } from '../../core/types';
import { DEFAULT_SYNC_URL } from '../../core/types';
import { relativeTime } from '../../core/format';
import { DeviceSelect } from '../components/DeviceSelect';
import { bridge, isWeb } from '../bridge';
import { updateText } from '../components/Update';
import { DevicesCard } from './Devices';

function Row({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div>
        <h4>{title}</h4>
        {desc && <p>{desc}</p>}
      </div>
      <div style={{ flex: 'none', display: 'flex', gap: 8, alignItems: 'center' }}>{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="switch" aria-label={label}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

export function SettingsPage({ state }: { state: AppState }) {
  const s = state.settings;
  const set = bridge.setSettings;
  const [budget, setBudget] = useState(s.dailyBudget?.toString().replace('.', ',') ?? '');
  const [rate, setRate] = useState(s.eurRate.toString().replace('.', ','));
  const [paths, setPaths] = useState(s.extraPaths.join('\n'));
  const [rkey, setRkey] = useState('');
  const [rkeyMsg, setRkeyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const isMac = state.platform === 'darwin';
  const parse = (v: string) => Number(v.replace(',', '.'));

  async function saveReviewKey(value: string | null) {
    setBusy(true);
    setRkeyMsg(null);
    const res = await bridge.setReviewKey(value);
    setBusy(false);
    if (res.ok) {
      setRkey('');
      setRkeyMsg({ ok: true, text: value ? 'Gespeichert. Das KI-Review findest du unter Analyse.' : 'Key entfernt.' });
    } else setRkeyMsg({ ok: false, text: res.error ?? 'Unbekannter Fehler' });
  }

  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <div className="page-head"><div><h1>Einstellungen</h1></div></div>

      {!isWeb && <><h2 className="section-label">Konten</h2>
      <AccountsCard state={state} /></>}

      <h2 className="section-label">Anzeige</h2>
      <div className="card"><div className="card-body">
        <Row title="Währung" desc="Claude rechnet in US-Dollar ab. In Euro zeigt die App den Betrag zum damaligen Tageskurs.">
          <div className="segmented" role="group" aria-label="Währung">
            {(['EUR', 'USD'] as const).map((c) => (
              <button key={c} aria-pressed={s.currency === c} onClick={() => void set({ currency: c })}>{c === 'EUR' ? '€ Euro' : '$ Dollar'}</button>
            ))}
          </div>
        </Row>
        {s.currency === 'EUR' && (
          <Row
            title="Umrechnung"
            desc={<>Jeder Eintrag wird mit dem EZB-Kurs des Tages umgerechnet, an dem du gearbeitet hast, nicht mit dem heutigen. Der Ersatzkurs rechts gilt nur, solange noch keine Tageskurse geladen sind.{state.fxInfo && <><br /><span className="faint">{state.fxInfo}</span></>}</>}
          >
            <input className="input num" style={{ width: 90, textAlign: 'right' }} value={rate} onChange={(e) => setRate(e.target.value)}
              onBlur={() => { const v = parse(rate); if (v > 0) void set({ eurRate: v }); else setRate(String(s.eurRate)); }} />
          </Row>
        )}
        {!isWeb && <Row title="Tagesbudget" desc="Du bekommst eine Mitteilung, sobald die heutigen Kosten das Budget erreichen. Leer lassen zum Abschalten.">
          <input className="input num" style={{ width: 90, textAlign: 'right' }} placeholder="z. B. 20" value={budget} onChange={(e) => setBudget(e.target.value)}
            onBlur={() => { const v = parse(budget); void set({ dailyBudget: budget.trim() && v > 0 ? v : null }); }} />
          <span className="muted">{s.currency === 'EUR' ? '€' : '$'}</span>
        </Row>}
      </div></div>

      {isWeb && <><h2 className="section-label">Geräte</h2>
      <DevicesCard /></>}
      {!isWeb && <>
      <h2 className="section-label">Synchronisieren</h2>
      <SyncCard state={state} />

      <h2 className="section-label">App</h2>
      <div className="card"><div className="card-body">
        {isMac && (
          <Row title="Kosten in der Menüleiste" desc="Zeigt die heutigen Kosten neben dem Symbol.">
            <Toggle label="Kosten in der Menüleiste" checked={s.showCostInMenuBar} onChange={(v) => void set({ showCostInMenuBar: v })} />
          </Row>
        )}
        <Row title="Beim Anmelden starten" desc={isMac ? 'Startet die App unsichtbar in der Menüleiste.' : 'Startet die App im Infobereich der Taskleiste.'}>
          <Toggle label="Beim Anmelden starten" checked={s.launchAtLogin} onChange={(v) => void set({ launchAtLogin: v })} />
        </Row>
        <Row title={`Updates · Version ${state.version}`} desc={updateText(state.update, state.platform)}>
          {state.update.ready
            ? <button className="btn primary small" onClick={() => void bridge.installUpdate()}>Neu starten</button>
            : state.update.available && state.update.url && !state.update.automatic
              ? <button className="btn primary small" onClick={() => void bridge.openExternal(state.update.url!)}>Herunterladen</button>
              : <button className="btn small" onClick={() => void bridge.checkUpdate()}>Jetzt prüfen</button>}
        </Row>
      </div></div>


      <h2 className="section-label">Analyse</h2>
      <div className="card"><div className="card-body">
        <Row
          title="Prompts lokal analysieren"
          desc="Erkennt Merkmale deiner Prompts (Dateiverweis, Ziel, Korrektur, vage) für die Analyse. Läuft nur auf deinem Rechner, der Text wird nicht gespeichert."
        >
          <Toggle label="Prompts lokal analysieren" checked={s.analyzePrompts} onChange={(v) => void set({ analyzePrompts: v })} />
        </Row>
        <Row
          title="KI-Review (optional)"
          desc="Nur wenn du unter Analyse auf „Review starten“ klickst, bewertet Claude eine Stichprobe deiner Prompts. Schlüssel, Tokens und E-Mail-Adressen werden vorher geschwärzt."
        >
          <div className="segmented" role="group" aria-label="KI-Review über">
            {([['local', 'Claude Code'], ['server', 'Eigener Server'], ['api', 'API-Key']] as const).map(([v, label]) => (
              <button key={v} aria-pressed={s.reviewVia === v} onClick={() => void set({ reviewVia: v })}>{label}</button>
            ))}
          </div>
        </Row>
        <div className="small" style={{ padding: '0 0 10px', color: state.review.ready ? 'var(--good)' : 'var(--text-2)' }}>
          {state.review.hint || (s.reviewVia === 'local'
            ? 'Nutzt das Claude Code auf diesem Rechner mit deinem Claude-Abo, ohne Extrakosten. Die App liest dabei keinen Login.'
            : s.reviewVia === 'server' ? 'Dein eigener Server führt das Review mit Claude Code über dein Abo aus. Einrichten: README, Abschnitt „KI-Review“.' : '')}
        </div>
        {s.reviewVia === 'api' && <>
          <div style={{ display: 'flex', gap: 8, padding: '4px 0 8px' }}>
            <input className="input" type="password" style={{ flex: 1 }} placeholder={state.review.keyConfigured ? 'Neuen Key eintragen, um ihn zu ersetzen' : 'sk-ant-api…'}
              value={rkey} onChange={(e) => setRkey(e.target.value)} autoComplete="off" spellCheck={false} aria-label="API-Key für das KI-Review" />
            <button className="btn primary" disabled={!rkey.trim() || busy} onClick={() => void saveReviewKey(rkey)}>{busy ? 'Prüfe …' : 'Speichern'}</button>
            {state.review.keyConfigured && <button className="btn" disabled={busy} onClick={() => void saveReviewKey(null)}>Entfernen</button>}
          </div>
        </>}
        {rkeyMsg && <div className="small" style={{ color: rkeyMsg.ok ? 'var(--good)' : 'var(--warn)' }}>{rkeyMsg.text}</div>}
      </div></div>

      <h2 className="section-label">Chat-Webseiten (claude.ai, ChatGPT, Gemini)</h2>
      <ClaudeAiCard state={state} />
      <h2 className="section-label">Weitere Anbieter</h2>
      <ProvidersCard state={state} />

      <h2 className="section-label">Datenquellen</h2>
      <div className="card"><div className="card-body">
        <Row title="Claude-Code-Ordner" desc="Automatisch gefunden:">
          <span />
        </Row>
        <div className="small" style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12 }}>
          {state.local.sources.length ? state.local.sources.map((p) => <span key={p} className="code">{p}</span>) : <span className="muted">Kein Ordner mit Claude-Code-Daten gefunden.</span>}
        </div>
        <div className="label" style={{ marginBottom: 6 }}>Weitere Ordner (einer pro Zeile)</div>
        <textarea className="input" rows={3} style={{ width: '100%', fontFamily: 'var(--mono)', fontSize: 12, resize: 'vertical' }} value={paths}
          placeholder={isMac ? '/Users/name/anderer-ordner/projects' : 'C:\\Users\\name\\anderer-ordner\\projects'}
          onChange={(e) => setPaths(e.target.value)}
          onBlur={() => void set({ extraPaths: paths.split('\n').map((p) => p.trim()).filter(Boolean) })} />
      </div></div>

      </>}

      <p className="small faint" style={{ margin: 0 }}>
        Kosten aus Claude Code, Codex und Gemini CLI sind ein API-Gegenwert nach den Listenpreisen der Anbieter (Stand Dez. 2026). Mit einem Abo
        zahlst du diesen Betrag nicht, er zeigt aber, wie viel Wert du daraus ziehst. Cursor und die API-Organisationen liefern echte Kosten.
      </p>
    </div>
  );
}

function SyncCard({ state }: { state: AppState }) {
  const sy = state.sync;
  const [url, setUrl] = useState(sy.url ?? DEFAULT_SYNC_URL);
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [manual, setManual] = useState(false);

  async function passkey() {
    setBusy(true);
    setMsg({ ok: true, text: 'Im Browser anmelden und das Gerät bestätigen …' });
    const res = await bridge.syncLogin(url);
    setBusy(false);
    setMsg(res.ok ? { ok: true, text: 'Verbunden. Der erste Abgleich läuft.' } : { ok: false, text: res.error ?? 'Unbekannter Fehler' });
  }

  async function save(connect: boolean) {
    setBusy(true);
    setMsg(null);
    const res = await bridge.setSync(connect ? url : null, connect ? token : null);
    setBusy(false);
    if (res.ok) {
      setToken('');
      setMsg({ ok: true, text: connect ? 'Verbunden. Der erste Abgleich läuft.' : 'Sync beendet.' });
    } else setMsg({ ok: false, text: res.error ?? 'Unbekannter Fehler' });
  }

  return (
    <div className="card"><div className="card-body">
      <Row
        title="Synchronisieren"
        desc={<>Lädt deine Nutzungsdaten (Tokens, Kosten, Prompt-Merkmale, keine Prompt-Texte) auf deinen eigenen Server und zeigt die Daten deiner anderen Geräte hier mit an. Die Anmeldung läuft über den Login deines Servers im Browser.</>}
      >
        {sy.configured ? <span className="badge good">{sy.device ?? 'verbunden'}</span> : <span className="badge">aus</span>}
      </Row>
      {sy.configured ? (
        <>
          <div className="small muted" style={{ marginBottom: 8 }}>
            {sy.url} · {sy.error ? <span style={{ color: 'var(--warn)' }}>{sy.error}</span> : sy.lastSync ? `zuletzt ${relativeTime(sy.lastSync)}` : 'erster Abgleich läuft'}
            {sy.remoteEntries > 0 && <> · {sy.remoteEntries.toLocaleString('de-DE')} Einträge von anderen Geräten</>}
          </div>
          <Row title="Angezeigte Geräte" desc="Alle Geräte zusammen oder nur ein Gerät. Gilt für Menüleiste, Statistik und Analyse und lässt sich auch oben in jeder Ansicht und im Menüleisten-Fenster umschalten.">
            <DeviceSelect state={state} />
          </Row>
          {(sy.devices?.length ?? 0) > 0 && (
            <div className="small muted" style={{ marginBottom: 8 }}>
              Auf dem Server: {sy.devices!.map((d) => `${d.name}${d.id === sy.deviceId ? ' (dieses Gerät)' : ''} · ${d.entries.toLocaleString('de-DE')} Einträge${d.lastTs ? `, zuletzt ${relativeTime(d.lastTs)}` : ''}`).join(' | ')}
              {sy.devices!.length < 2 && <> · Damit Mac und PC zusammen erscheinen, auf dem anderen Gerät ebenfalls „Synchronisieren“ mit demselben Server einrichten.</>}
            </div>
          )}
          <button className="btn" disabled={busy} onClick={() => void save(false)}>Sync beenden</button>
        </>
      ) : !manual ? (
        <div style={{ display: 'flex', gap: 8, padding: '4px 0 8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input className="input" style={{ flex: '1 1 220px' }} value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} placeholder="https://tracker.example.com" aria-label="Server-Adresse" />
          <button className="btn primary" disabled={!url.trim() || busy} onClick={() => void passkey()}>{busy ? 'Warte auf Browser …' : 'Im Browser verbinden'}</button>
          <button className="btn ghost" onClick={() => setManual(true)}>Code eingeben</button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, padding: '4px 0 8px', flexWrap: 'wrap' }}>
          <input className="input" style={{ flex: '1 1 220px' }} value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} placeholder="https://tracker.example.com" aria-label="Server-Adresse" />
          <input className="input" type="password" style={{ flex: '1 1 220px' }} placeholder="Geräte-Code (cut_…)" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} aria-label="Geräte-Code" />
          <button className="btn primary" disabled={!url.trim() || !token.trim() || busy} onClick={() => void save(true)}>{busy ? 'Prüfe …' : 'Verbinden'}</button>
        </div>
      )}
      {msg && <div className="small" style={{ color: msg.ok ? 'var(--good)' : 'var(--warn)' }}>{msg.text}</div>}
    </div></div>
  );
}

const newId = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function AccountsCard({ state }: { state: AppState }) {
  const accounts = state.settings.accounts;
  const save = (next: typeof accounts) => void bridge.setSettings({ accounts: next });
  const update = (id: string, patch: Partial<(typeof accounts)[number]>) => save(accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)));

  return (
    <div className="card"><div className="card-body">
      <Row
        title="Claude-Konten"
        desc={<>Pro Konto wählst du die Quellen frei: <b>Lokal</b> wertet die Claude-Code-Logs aus, <b>Abo</b> zeigt die 5-Stunden- und Wochenlimits von Pro/Max (aus der Statuszeile von Claude Code, ohne Login), <b>API</b> holt die Kosten deiner Organisation per Admin-Key.</>}
      >
        <button className="btn" onClick={() => save([...accounts, { id: newId(), name: `Konto ${accounts.length + 1}`, configDir: '', local: true, subscription: true, api: false }])}>Konto hinzufügen</button>
      </Row>
      {accounts.map((a, i) => (
        <AccountRow key={a.id} account={a} index={i} keyConfigured={state.accountKeys.find((k) => k.id === a.id)?.keyConfigured ?? false} statusline={state.accountKeys.find((k) => k.id === a.id)?.statusline ?? false}
          onChange={(p) => update(a.id, p)} onRemove={accounts.length > 1 ? () => save(accounts.filter((x) => x.id !== a.id)) : undefined} />
      ))}
    </div></div>
  );
}

function AccountRow({ account: a, index, keyConfigured, statusline, onChange, onRemove }: {
  account: AppState['settings']['accounts'][number]; index: number; keyConfigured: boolean; statusline: boolean;
  onChange: (p: Partial<AppState['settings']['accounts'][number]>) => void; onRemove?: () => void;
}) {
  const [name, setName] = useState(a.name);
  const [dir, setDir] = useState(a.configDir ?? '');
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function saveKey(value: string | null) {
    setBusy(true);
    setMsg(null);
    const res = await bridge.setAccountKey(a.id, value);
    setBusy(false);
    if (res.ok) {
      setKey('');
      setMsg({ ok: true, text: value ? 'Verbunden. Daten werden geladen.' : 'Key entfernt.' });
    } else setMsg({ ok: false, text: res.error ?? 'Unbekannter Fehler' });
  }

  async function setStatusline(on: boolean) {
    setBusy(true);
    setMsg(null);
    const res = await bridge.setStatusline(a.id, on);
    setBusy(false);
    setMsg(res.ok ? { ok: true, text: on ? 'Verbunden. Die Limits erscheinen nach der nächsten Antwort in Claude Code.' : 'Getrennt. Deine frühere Statuszeile ist wiederhergestellt.' } : { ok: false, text: res.error ?? 'Unbekannter Fehler' });
  }

  return (
    <div className="account-row">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input className="input" style={{ width: 160, fontWeight: 600 }} value={name} aria-label="Kontoname" onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== a.name && onChange({ name: name.trim() })} />
        <div className="chips" role="group" aria-label="Quellen">
          {(['local', 'subscription', 'api'] as const).map((k) => (
            <button key={k} aria-pressed={a[k]} onClick={() => onChange({ [k]: !a[k] })}>{a[k] ? '✓ ' : ''}{k === 'local' ? 'Lokal' : k === 'subscription' ? 'Abo' : 'API'}</button>
          ))}
        </div>
        <span style={{ flex: 1 }} />
        {onRemove && <button className="btn ghost" onClick={onRemove}>Entfernen</button>}
      </div>
      {(a.local || a.subscription) && (
        <div className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
          <span className="muted" style={{ width: 150, flex: 'none' }}>Claude-Code-Ordner</span>
          <input className="input" style={{ flex: 1, fontFamily: 'var(--mono)', fontSize: 12 }} value={dir}
            placeholder={index === 0 ? 'Standard (~/.claude)' : 'z. B. ~/.claude-arbeit (CLAUDE_CONFIG_DIR)'}
            onChange={(e) => setDir(e.target.value)} onBlur={() => dir.trim() !== (a.configDir ?? '') && onChange({ configDir: dir.trim() || null })} />
        </div>
      )}
      {a.subscription && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
          <span className="small muted" style={{ width: 150, flex: 'none' }}>Abo-Limits {statusline ? <span className="badge good">verbunden</span> : null}</span>
          <span className="small faint" style={{ flex: 1 }}>
            {statusline ? 'Kommen aus der Statuszeile von Claude Code und aktualisieren sich, während du Claude Code nutzt.' : 'Trägt die App in die Statuszeile von Claude Code ein (settings.json). Kein Login, kein Token; eine vorhandene Statuszeile bleibt sichtbar.'}
          </span>
          {statusline
            ? <button className="btn" disabled={busy} onClick={() => void setStatusline(false)}>Trennen</button>
            : <button className="btn primary" disabled={busy} onClick={() => void setStatusline(true)}>Abo verbinden</button>}
        </div>
      )}
      {a.api && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
          <span className="small muted" style={{ width: 150, flex: 'none' }}>Admin-Key {keyConfigured ? <span className="badge good">verbunden</span> : null}</span>
          <input className="input" type="password" style={{ flex: 1 }} placeholder={keyConfigured ? 'Neuen Key eintragen, um ihn zu ersetzen' : 'sk-ant-admin…'}
            value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
          <button className="btn primary" disabled={!key.trim() || busy} onClick={() => void saveKey(key)}>{busy ? 'Prüfe …' : 'Verbinden'}</button>
          {keyConfigured && <button className="btn" disabled={busy} onClick={() => void saveKey(null)}>Entfernen</button>}
        </div>
      )}
      {msg && <div className="small" style={{ color: msg.ok ? 'var(--good)' : 'var(--warn)', marginTop: 6 }}>{msg.text}</div>}
    </div>
  );
}

/** Codex, Gemini CLI (lokal) sowie OpenAI und Cursor (Organisations-APIs). */
const EXT_URL = 'https://github.com/christian-hnl/ai-usage-analytics/releases/latest';

function ClaudeAiCard({ state }: { state: AppState }) {
  const c = state.providers.claudeAi;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [code, setCode] = useState<string | null>(null);
  async function importExport() {
    setBusy(true);
    const r = await bridge.importClaudeExport();
    setBusy(false);
    if (r.ok || r.error) setMsg({ ok: r.ok, text: r.ok ? r.info ?? 'Importiert.' : r.error ?? '' });
  }
  async function pair(on: boolean) {
    const r = await bridge.pairExtension(on);
    setCode(r.ok && r.code ? r.code : null);
    if (!r.ok) setMsg({ ok: false, text: r.error ?? '' });
  }
  return (
    <div className="card"><div className="card-body">
      <Row title="Datenexport importieren" desc={<>Offizieller Weg: in claude.ai unter Einstellungen → Datenschutz → <b>Daten exportieren</b> oder in ChatGPT unter Einstellungen → Datenkontrollen → <b>Exportieren</b>, die ZIP aus der E-Mail hier auswählen. Zählt alle Chats mit Datum. Anthropic nennt keine Tokens, die App schätzt sie aus der Textlänge. Texte werden nicht gespeichert.{c.importedAt && <> Zuletzt importiert: {relativeTime(c.importedAt)}</>}</>}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {c.answers > 0 && <span className="badge good">{c.conversations} Chats</span>}
          <button className="btn" disabled={busy} onClick={() => void importExport()}>{busy ? 'Lese …' : 'Export wählen'}</button>
        </div>
      </Row>
      <Row title="Live mitzählen (Browser-Erweiterung)" desc={<>Die Erweiterung liest auf claude.ai, chatgpt.com und gemini.google.com nur mit, was in deinem Tab angezeigt wird, und schickt Zeichenzahlen an diese App (nur 127.0.0.1). Gezählt werden nur Antworten, die live entstehen. <b>Achtung:</b> Die Nutzungsbedingungen von Anthropic und OpenAI verbieten automatisierten Zugriff. Die Erweiterung stellt zwar selbst keine Anfragen, ein Restrisiko für dein Konto bleibt. Installation: ZIP aus dem <a href={EXT_URL} onClick={(e) => { e.preventDefault(); void bridge.openExternal(EXT_URL); }}>Release</a> entpacken, im Browser unter Erweiterungen „Entpackte Erweiterung laden“.{c.lastLive && <> Zuletzt live gezählt: {relativeTime(c.lastLive)}</>}</>}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {c.paired ? <><span className="badge good">gekoppelt</span><button className="btn" onClick={() => void pair(true)}>Neuer Code</button><button className="btn" onClick={() => void pair(false)}>Trennen</button></>
            : <button className="btn primary" onClick={() => void pair(true)}>Koppeln</button>}
        </div>
      </Row>
      {code && (
        <div className="small" style={{ padding: '0 0 12px' }}>
          Kopplungs-Code für die Erweiterung (dort im Symbol einfügen): <span className="code" style={{ userSelect: 'all' }}>{code}</span>
        </div>
      )}
      {msg && <div className="small" style={{ padding: '0 0 12px', color: msg.ok ? 'var(--good)' : 'var(--warn)' }}>{msg.text}</div>}
      {c.answers > 0 && (
        <div className="small faint" style={{ paddingBottom: 12 }}>
          {c.answers} Antworten in {c.conversations} Chats
          {c.bySite && Object.keys(c.bySite).length > 0 && <> ({Object.entries(c.bySite).map(([k, v]) => `${k}: ${v}`).join(', ')})</>}
          , jeweils als eigenes Konto. Kosten sind ein geschätzter API-Gegenwert, mit dem Abo zahlst du sie nicht.{' '}
          <button className="btn ghost" style={{ padding: '0 4px' }} onClick={() => void bridge.clearClaudeAi()}>Daten löschen</button>
        </div>
      )}
    </div></div>
  );
}

function ProvidersCard({ state }: { state: AppState }) {
  const p = state.providers;
  const s = state.settings;
  const found = (n: number, on: boolean) => (!on ? <span className="badge">aus</span> : n ? <span className="badge good">{n} Sitzungen</span> : <span className="badge">nichts gefunden</span>);
  return (
    <div className="card"><div className="card-body">
      <Row title="Codex (OpenAI)" desc={<>Liest die Sitzungen in <span className="code">~/.codex/sessions</span>. Kosten als API-Gegenwert nach OpenAI-Listenpreisen. Mit ChatGPT-Abo zahlst du sie nicht.</>}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {found(p.codex.sessions, p.codex.enabled)}
          <Toggle label="Codex auswerten" checked={s.tools.codex} onChange={(v) => void bridge.setSettings({ tools: { ...s.tools, codex: v } })} />
        </div>
      </Row>
      <Row title="Gemini CLI (Google)" desc={<>Liest die Sitzungen in <span className="code">~/.gemini/tmp</span>. Kosten als API-Gegenwert nach Gemini-Listenpreisen. Im kostenlosen Kontingent zahlst du sie nicht.</>}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {found(p.gemini.sessions, p.gemini.enabled)}
          <Toggle label="Gemini CLI auswerten" checked={s.tools.gemini} onChange={(v) => void bridge.setSettings({ tools: { ...s.tools, gemini: v } })} />
        </div>
      </Row>
      <Row title="Cline, Roo Code, Kilo Code" desc={<>Liest die Aufgaben dieser VS-Code-Erweiterungen (auch in Cursor, Windsurf und VSCodium). Sie speichern Tokens und Kosten je Anfrage, die App übernimmt die Kosten, die die Erweiterung selbst meldet.{p.cline && Object.keys(p.cline.found).length > 0 && <> Gefunden: {Object.entries(p.cline.found).map(([k, v]) => `${k} (${v})`).join(', ')}.</>}</>}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {found(Object.values(p.cline?.found ?? {}).reduce((a, b) => a + b, 0), s.tools.cline !== false)}
          <Toggle label="Cline-Erweiterungen auswerten" checked={s.tools.cline !== false} onChange={(v) => void bridge.setSettings({ tools: { ...s.tools, cline: v } })} />
        </div>
      </Row>
      <Row title="OpenCode" desc={<>Liest <span className="code">~/.local/share/opencode</span> (Nachrichten-Dateien und Datenbank). Bekannte Modelle nach Listenpreis, sonst der Wert, den OpenCode selbst berechnet (lokale Modelle: 0 €).{p.opencode?.note && <> <span style={{ color: 'var(--warn)' }}>{p.opencode.note}</span></>}</>}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {found(p.opencode?.sessions ?? 0, s.tools.opencode !== false)}
          <Toggle label="OpenCode auswerten" checked={s.tools.opencode !== false} onChange={(v) => void bridge.setSettings({ tools: { ...s.tools, opencode: v } })} />
        </div>
      </Row>
      <KeyRow provider="openai" title="OpenAI-Organisation"
        desc={<>Admin-Key (<span className="code">sk-admin-…</span>) aus den Organisations-Einstellungen. Holt echte Kosten und Tokens und zeigt sie unter API-Organisation, getrennt von Codex, damit nichts doppelt zählt.</>}
        placeholder="sk-admin-…" state={p.openai} />
      <KeyRow provider="cursor" title="Cursor-Team"
        desc={<>Admin-API-Key aus dem Cursor-Dashboard (nur Team- und Business-Konten). Holt die tatsächlich berechneten Kosten, stündlich.</>}
        placeholder="key_…" state={p.cursor}>
        {p.cursor.keyConfigured && <CursorEmail email={s.cursorEmail} />}
      </KeyRow>
    </div></div>
  );
}

function KeyRow({ provider, title, desc, placeholder, state: st, children }: {
  provider: 'openai' | 'cursor'; title: string; desc: ReactNode; placeholder: string;
  state: { keyConfigured: boolean; error: string | null; fetchedAt: number | null }; children?: ReactNode;
}) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function save(k: string | null) {
    setBusy(true);
    const r = await bridge.setProviderKey(provider, k);
    setBusy(false);
    if (r.ok) setKey('');
    setMsg(r.ok ? { ok: true, text: k ? 'Gespeichert, die Daten werden geladen.' : 'Entfernt.' } : { ok: false, text: r.error ?? 'Unbekannter Fehler' });
  }
  const badge = !st.keyConfigured ? <span className="badge">nicht eingerichtet</span>
    : st.error ? <span className="badge warn" title={st.error}>Fehler</span>
    : <span className="badge good">{st.fetchedAt ? `geladen ${relativeTime(st.fetchedAt)}` : 'eingerichtet'}</span>;
  return (
    <>
      <Row title={title} desc={desc}>{badge}</Row>
      <div style={{ display: 'flex', gap: 8, padding: '4px 0 8px' }}>
        <input className="input" type="password" style={{ flex: 1 }} placeholder={st.keyConfigured ? 'Neuen Key eintragen, um ihn zu ersetzen' : placeholder}
          value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} aria-label={`${title}: Key`} />
        <button className="btn primary" disabled={!key.trim() || busy} onClick={() => void save(key)}>{busy ? 'Prüfe …' : 'Speichern'}</button>
        {st.keyConfigured && <button className="btn" disabled={busy} onClick={() => void save(null)}>Entfernen</button>}
      </div>
      {children}
      {(msg || st.error) && <div className="small" style={{ color: msg?.ok ? 'var(--good)' : 'var(--warn)', marginBottom: 8 }}>{msg?.text ?? st.error}</div>}
    </>
  );
}

function CursorEmail({ email }: { email: string | null }) {
  const [v, setV] = useState(email ?? '');
  return (
    <div style={{ padding: '0 0 10px' }}>
      <div className="small muted" style={{ marginBottom: 6 }}>Nur meine Nutzung (E-Mail im Cursor-Team, leer = ganzes Team). Bleibt auf diesem Rechner.</div>
      <input className="input" type="email" style={{ width: '100%' }} placeholder="du@beispiel.de" value={v}
        onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() !== (email ?? '') && void bridge.setSettings({ cursorEmail: v.trim() || null })} aria-label="Cursor: E-Mail" />
    </div>
  );
}
