import { LimitsCard } from '../components/Limits';
import { Counted } from '../components/Motion';
import { useState, type ReactNode } from 'react';
import { formatDate, formatDuration, formatMoney, formatPct, formatTokens, relativeTime } from '../../core/format';
import { familyOf, prettyModel } from '../../core/pricing';
import type { AppState, GroupRow, Settings } from '../../core/types';
import { bridge, isWeb } from '../bridge';
import { CostBars, familyColor, Meter } from '../components/Charts';
import { RangePicker } from '../components/RangePicker';
import { deviceViewLabel } from '../components/DeviceSelect';
import { Alert, Cloud, Logo } from '../components/Icons';

type Money = Pick<Settings, 'currency' | 'eurRate'>;

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function Stat({ label, value, foot }: { label: string; value: ReactNode; foot?: ReactNode }) {
  return (
    <div className="card stat">
      <span className="label">{label}</span>
      <span className="big num"><Counted>{value}</Counted></span>
      {foot && <span className="small muted">{foot}</span>}
    </div>
  );
}

export function NoData({ state, go }: { state?: AppState; go?: (p: string) => void }) {
  if (isWeb || !state || !go) {
    return (
      <div className="card empty">
        <Logo size={32} />
        <h3>Noch keine Daten</h3>
        {isWeb && state && state.local.sources.length === 0 ? (
          <>
            <p>Noch ist kein Gerät verbunden. So kommen deine Daten hierher:</p>
            <ol className="small" style={{ textAlign: 'left', margin: '4px auto 0', maxWidth: 440, lineHeight: 1.7, color: 'var(--text-2)' }}>
              <li>Die Desktop-App auf deinem Rechner installieren (<a href="https://github.com/christian-hnl/ai-usage-analytics/releases/latest" target="_blank" rel="noreferrer">Download</a>).</li>
              <li>In der App unter Einstellungen → Synchronisieren diese Adresse eintragen: <code>{location.origin}</code></li>
              <li>„Im Browser verbinden“ klicken und hier bestätigen.</li>
            </ol>
          </>
        ) : (
          <p>{isWeb ? 'Sobald eine verbundene Desktop-App synchronisiert, erscheinen hier ihre Daten.' : 'Sobald du Claude Code, Codex oder Gemini CLI verwendest, erscheinen hier deine Kosten und Tokens.'}</p>
        )}
      </div>
    );
  }
  const keys = state.accountKeys;
  const abo = keys.some((k) => k.statusline);
  return (
    <div className="card onboard">
      <Logo size={64} />
      <div>
        <h2>Willkommen bei AI Usage Analytics</h2>
        <p>Die App liest die Daten, die Claude Code, Codex und Gemini CLI ohnehin auf deinem Rechner speichern. Es gibt kein Konto und keine Anmeldung. Drei Schritte, die meisten optional:</p>
        <div className="steps">
          <div className="step">
            <div>
              <h4>Claude Code, Codex oder Gemini CLI benutzen</h4>
              <p>Gesucht wird in <span className="code">~/.claude/projects</span>, <span className="code">~/.codex</span> und <span className="code">~/.gemini</span>. Liegen deine Daten woanders, trag den Ordner unter Einstellungen ein.</p>
            </div>
            <button className="btn" onClick={() => go('settings')}>Ordner wählen</button>
          </div>
          <div className={`step ${abo ? 'done' : ''}`}>
            <div>
              <h4>Abo-Limits anzeigen (Pro/Max)</h4>
              <p>Verbindet die App mit der Statuszeile von Claude Code. Kein Login, kein Token.</p>
            </div>
            {!abo && <button className="btn" onClick={() => go('settings')}>Abo verbinden</button>}
          </div>
          <div className={`step ${state.sync.configured ? 'done' : ''}`}>
            <div>
              <h4>Geräte synchronisieren</h4>
              <p>Mit deinem eigenen Server siehst du alle Rechner zusammen, ohne Doppelte. Anleitung in der README.</p>
            </div>
            {!state.sync.configured && <button className="btn" onClick={() => go('settings')}>Einrichten</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

function ModelDot({ model }: { model: string }) {
  return <i className="dot" style={{ background: familyColor(familyOf(model)) }} />;
}

export function OverviewPage({ state, go }: { state: AppState; go: (p: string) => void }) {
  const { local, money: m } = state;
  const label = local.range.label;
  const prevNote = local.yesterday.cost > 0 ? `gestern ${formatMoney(local.yesterday.cost, m)}` : 'gestern keine Nutzung';
  const activeDays = local.stats.current.activeDays;
  return (
    <div className="page">
      <PageHead title="Übersicht" sub={`${deviceViewLabel(state) ? `${deviceViewLabel(state)} · ` : ''}${state.settings.accountFilter ?? 'Alle Konten'} · ${label} · Kosten als API-Gegenwert`}>
        <RangePicker state={state} />
      </PageHead>
      {!local.hasData ? (
        <NoData state={state} go={go} />
      ) : (
        <>
          <div className="grid-4">
            <Stat label="Heute" value={formatMoney(local.today.cost, m)} foot={prevNote} />
            <Stat label={label} value={formatMoney(local.totals.cost, m)} foot={`Ø ${formatMoney(local.totals.cost / Math.max(1, activeDays), m)} pro aktivem Tag`} />
            <Stat label="Tokens" value={formatTokens(local.totals.total)} foot={`${local.totals.messages.toLocaleString('de-DE')} Antworten`} />
            <Stat
              label="Effizienz-Score"
              value={<>{local.efficiency.score}<span className="faint" style={{ fontSize: 14 }}> / 100</span></>}
              foot={<a href="#" onClick={(e) => { e.preventDefault(); go('analysis'); }} style={{ color: 'var(--accent)', textDecoration: 'none' }}>Analyse ansehen →</a>}
            />
          </div>
          <LimitsCard state={state} />

          <div className="card">
            <div className="card-head"><h3 className="card-title">Kosten im Zeitraum</h3></div>
            <div className="card-body"><CostBars days={local.days} money={m} /></div>
          </div>

          <div className="grid-3-1">
            <div className="card">
              <div className="card-head"><h3 className="card-title">Modelle</h3></div>
              <div className="card-body" style={{ paddingTop: 8 }}>
                <GroupTable rows={local.models} money={m} name={(r) => <><ModelDot model={r.key} /> {prettyModel(r.key)}</>} total={local.totals.cost} />
              </div>
            </div>
            <BlockCard state={state} />
          </div>
        </>
      )}
    </div>
  );
}

function BlockCard({ state }: { state: AppState }) {
  const { local, money: m } = state;
  const b = local.currentBlock;
  const now = Date.now();
  return (
    <div className="card">
      <div className="card-head">
        <h3 className="card-title">5-Stunden-Fenster</h3>
        {b ? <span className="badge accent">aktiv</span> : <span className="badge">inaktiv</span>}
      </div>
      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {b ? (
          <>
            <div>
              <div className="big num"><Counted>{formatMoney(b.totals.cost, m)}</Counted></div>
              <div className="small muted">noch {formatDuration(b.end - now)} · {formatTokens(b.totals.total)} Tokens</div>
            </div>
            <Meter value={local.maxBlockCost ? b.totals.cost / local.maxBlockCost : 0} projected={local.maxBlockCost ? b.projectedCost / local.maxBlockCost : undefined} />
            <div className="small muted">
              Aktuell {formatMoney(b.burnRate, m)} pro Stunde. Bei diesem Tempo endet das Fenster bei etwa {formatMoney(b.projectedCost, m)}
              {local.maxBlockCost > 0 && <>, dein bisheriger Höchstwert liegt bei {formatMoney(local.maxBlockCost, m)}</>}.
            </div>
          </>
        ) : (
          <div className="small muted">
            Claude Pro und Max begrenzen die Nutzung in Fenstern von 5 Stunden. Ein neues Fenster startet mit deiner nächsten Anfrage.
          </div>
        )}
      </div>
    </div>
  );
}

function GroupTable({ rows, money, name, total, showMessages = true }: { rows: GroupRow[]; money: Money; name: (r: GroupRow) => ReactNode; total: number; showMessages?: boolean }) {
  return (
    <table className="list">
      <thead>
        <tr>
          <th>Name</th>
          <th className="r">Tokens</th>
          {showMessages && <th className="r">Antworten</th>}
          <th className="r">Cache</th>
          <th className="r">Kosten</th>
          <th className="bar-cell" />
        </tr>
      </thead>
      <tbody>
        {rows.slice(0, 50).map((r) => {
          const prompt = r.input + r.cacheRead + r.cacheWrite;
          return (
            <tr key={r.key}>
              <td><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>{name(r)}</span></td>
              <td className="r">{formatTokens(r.total)}</td>
              {showMessages && <td className="r">{r.messages.toLocaleString('de-DE')}</td>}
              <td className="r">{prompt ? formatPct(r.cacheRead / prompt) : '–'}</td>
              <td className="r" style={{ fontWeight: 600 }}>{formatMoney(r.cost, money)}</td>
              <td className="bar-cell"><Meter value={total ? r.cost / total : 0} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function ProjectsPage({ state }: { state: AppState }) {
  const { local, money: m } = state;
  return (
    <div className="page">
      <PageHead title="Projekte" sub={`Nach Arbeitsordner · ${local.range.label}`}><RangePicker state={state} /></PageHead>
      {!local.hasData ? <NoData state={state} /> : (
        <div className="card"><div className="card-body">
          <GroupTable
            rows={local.projects}
            money={m}
            total={local.totals.cost}
            name={(r) => (<><span style={{ fontWeight: 500 }}>{r.key}</span><span className="small faint">{relativeTime(r.lastActive)}</span></>)}
          />
        </div></div>
      )}
    </div>
  );
}

export function SessionsPage({ state }: { state: AppState }) {
  const { local, money: m } = state;
  const [shown, setShown] = useState(50);
  return (
    <div className="page">
      <PageHead title="Sessions" sub={`Einzelne Unterhaltungen aller Tools, neueste zuerst · ${local.range.label}`}><RangePicker state={state} /></PageHead>
      {!local.hasData ? <NoData state={state} /> : (
        <div className="card"><div className="card-body">
          <table className="list">
            <thead>
              <tr>
                <th>Start</th><th>Projekt</th><th>Modell</th><th className="r">Dauer</th><th className="r opt">Prompts</th><th className="r opt">Antworten</th>
                <th className="r opt">Ø Kontext</th><th className="r">Kosten</th>
              </tr>
            </thead>
            <tbody>
              {local.sessions.slice(0, shown).map((s) => (
                <tr key={s.sessionId}>
                  <td className="num">{formatDate(s.start, { day: '2-digit', month: '2-digit' })}, {new Date(s.start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="clip" style={{ fontWeight: 500 }} title={s.project}>{s.project}</td>
                  <td><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><ModelDot model={s.mainModel} />{prettyModel(s.mainModel)}</span></td>
                  <td className="r">{formatDuration(s.end - s.start)}</td>
                  <td className="r opt">{s.prompts}</td>
                  <td className="r opt">{s.messages}</td>
                  <td className="r opt">
                    {s.avgContext > 150_000 ? <span className="badge warn">{formatTokens(s.avgContext)}</span> : formatTokens(s.avgContext)}
                  </td>
                  <td className="r" style={{ fontWeight: 600 }}>{formatMoney(s.cost, m)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {local.sessions.length > shown && (
            <div style={{ textAlign: 'center', paddingTop: 12 }}>
              <button className="btn small" onClick={() => setShown(shown + 50)}>{local.sessions.length - shown <= 50 ? `Alle weiteren ${local.sessions.length - shown} anzeigen` : `50 weitere von ${local.sessions.length - shown} anzeigen`}</button>
            </div>
          )}
        </div></div>
      )}
    </div>
  );
}

export function ApiPage({ state, go }: { state: AppState; go: (p: string) => void }) {
  const { api, money: m } = state;
  return (
    <div className="page">
      <PageHead title="API-Organisation" sub="Tatsächliche Kosten deiner Anthropic- und OpenAI-Organisation laut deren Nutzungs-APIs">
        {api.configured && <RangePicker state={state} />}
      </PageHead>
      {!api.configured ? (
        <div className="card empty">
          <Cloud size={32} />
          <h3>Optional: API-Organisation verbinden</h3>
          <p style={{ maxWidth: 520, margin: '0 auto 16px' }}>
            Wenn du über die API abrechnest, kann die App deine echten Kosten pro Tag und Modell abrufen. Dafür brauchst du einen
            Admin-Key aus der Claude Console bzw. von OpenAI. Er wird verschlüsselt im Schlüsselbund deines Systems gespeichert.
          </p>
          <button className="btn primary" onClick={() => go('settings')}>Admin-Key eintragen</button>
        </div>
      ) : api.error ? (
        <div className="card empty">
          <Alert size={28} />
          <h3>Abruf fehlgeschlagen</h3>
          <p>{api.error}</p>
          <button className="btn" onClick={() => void bridge.refresh()}>Erneut versuchen</button>
        </div>
      ) : (
        <>
          <div className="grid-4">
            <Stat label={`Kosten · ${state.local.range.label}`} value={formatMoney(api.range.cost, m)} foot="nach Rabatten, vor Guthaben" />
            <Stat label="Tokens" value={formatTokens(api.range.total)} foot={`${formatTokens(api.range.output)} davon Output`} />
            <Stat label="Cache-Quote" value={formatPct(api.cacheHitRate)} foot="Anteil des Inputs aus dem Cache" />
            <Stat label="Stand" value={api.fetchedAt ? relativeTime(api.fetchedAt) : '…'} foot="Daten bis zu 24 Std. verzögert" />
          </div>
          <div className="card">
            <div className="card-head"><h3 className="card-title">Kosten im Zeitraum (UTC-Tage)</h3></div>
            <div className="card-body"><CostBars days={api.days} money={m} /></div>
          </div>
          <div className="card">
            <div className="card-head"><h3 className="card-title">Modelle</h3></div>
            <div className="card-body" style={{ paddingTop: 8 }}>
              <GroupTable rows={api.models} money={m} total={api.range.cost} showMessages={false} name={(r) => <><ModelDot model={r.key} /> {prettyModel(r.key)}</>} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
