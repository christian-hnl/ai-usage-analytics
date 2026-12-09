import { useState } from 'react';
import { CATEGORY_LABELS } from '../../core/analysis';
import { fillAmount, formatMoney, relativeTime } from '../../core/format';
import type { AppState, Check, CheckCategory } from '../../core/types';
import { bridge, isDemo, isWeb } from '../bridge';
import { Meter, ScoreRing } from '../components/Charts';
import { Alert, Bulb, Check as CheckIcon, External, Sparkle } from '../components/Icons';
import { RangePicker } from '../components/RangePicker';
import { NoData, PageHead } from './Pages';

const ICON = { good: <CheckIcon />, tip: <Bulb />, warn: <Alert />, na: <span style={{ fontSize: 13 }}>–</span> };
const STATUS_LABEL = { good: 'gut', tip: 'Tipp', warn: 'wichtig', na: 'keine Daten' };

function CheckRow({ c, state }: { c: Check; state: AppState }) {
  const m = state.money;
  return (
    <div className="check">
      <div className={`ic ${c.status}`}>{ICON[c.status]}</div>
      <div>
        <h4>
          {c.title}
          <span className={`badge ${c.status === 'warn' ? 'warn' : c.status === 'good' ? 'good' : c.status === 'tip' ? 'accent' : ''}`}>{STATUS_LABEL[c.status]}</span>
        </h4>
        <div className="detail">{c.detail}</div>
        <p className="advice">{fillAmount(c.advice, c.amount, m)}</p>
        <div className="meta">
          <span>{c.evidence === 'docs' ? 'Empfehlung von Anthropic' : 'Faustregel dieser App'}</span>
          {c.source && (
            <a onClick={() => void bridge.openExternal(c.source!)} title={c.source}>
              Quelle <External size={11} />
            </a>
          )}
        </div>
      </div>
      <div className="right">
        <div className="metric">{fillAmount(c.metric, c.amount, m)}</div>
        {c.saving !== undefined && c.saving > 0.01 && c.status !== 'good' && (
          <div className="small" style={{ color: 'var(--good)', marginTop: 4 }}>≈ {formatMoney(c.saving, m)} sparbar</div>
        )}
      </div>
    </div>
  );
}

export function AnalysisPage({ state, go }: { state: AppState; go: (p: string) => void }) {
  const { local } = state;
  const e = local.efficiency;
  const [filter, setFilter] = useState<'all' | 'todo'>('todo');
  const cats = Object.keys(CATEGORY_LABELS) as CheckCategory[];
  const visible = e.checks.filter((c) => filter === 'all' || c.status === 'warn' || c.status === 'tip');
  const order = { warn: 0, tip: 1, good: 2, na: 3 };

  return (
    <div className="page">
      <PageHead title="Analyse" sub={`Wie effizient du Claude Code nutzt · ${local.range.label}`}>
        <RangePicker state={state} />
      </PageHead>
      {!local.hasData ? <NoData state={state} /> : (
        <>
          <div className="card">
            <div className="card-body" style={{ display: 'flex', gap: 32, alignItems: 'center' }}>
              <ScoreRing score={e.score} size={140} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {e.categories.map((c) => (
                  <div key={c.id} className="cat-row">
                    <span style={{ fontWeight: 500 }}>{c.label}</span>
                    {c.score === null ? <span className="small faint">keine Daten</span> : (
                      <Meter value={c.score} tone={c.score >= 0.75 ? 'good' : c.score < 0.5 ? 'warn' : undefined} />
                    )}
                    <span className="num muted small" style={{ textAlign: 'right' }}>{c.score === null ? '' : Math.round(c.score * 100)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <ReviewCard state={state} go={go} />

          <div className="card">
            <div className="card-head">
              <h3 className="card-title">Prüfpunkte</h3>
              <div className="segmented" role="group" aria-label="Filter">
                <button aria-pressed={filter === 'todo'} onClick={() => setFilter('todo')}>Verbesserungen</button>
                <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Alle {e.checks.length}</button>
              </div>
            </div>
            <div className="card-body">
              {visible.length === 0 && <div className="muted">Keine offenen Verbesserungen im Zeitraum. Unter „Alle“ siehst du jeden Prüfpunkt.</div>}
              {cats.map((cat) => {
                const list = visible.filter((c) => c.category === cat).sort((a, b) => order[a.status] - order[b.status]);
                if (!list.length) return null;
                return (
                  <div key={cat} style={{ marginBottom: 18 }}>
                    <div className="label" style={{ textTransform: 'uppercase', letterSpacing: '0.04em', fontSize: 11, color: 'var(--text-3)', marginBottom: 10 }}>{CATEGORY_LABELS[cat]}</div>
                    {list.map((c) => <CheckRow key={c.id} c={c} state={state} />)}
                  </div>
                );
              })}
            </div>
          </div>
          <p className="small faint" style={{ margin: 0 }}>
            Prüfpunkte mit „Empfehlung von Anthropic“ beruhen auf der offiziellen Claude-Code-Dokumentation (Stand Dez. 2026). Schwellenwerte und Score sind
            Faustregeln dieser App, Ersparnisse grobe Schätzungen. Prompt-Merkmale werden lokal erkannt, der Text wird nicht gespeichert.
          </p>
        </>
      )}
    </div>
  );
}

function ReviewCard({ state, go }: { state: AppState; go: (p: string) => void }) {
  const r = state.review;
  const m = state.moneyNow;
  const [showPreview, setShowPreview] = useState(false);
  const last = r.last;

  return (
    <div className="card">
      <div className="card-head">
        <h3 className="card-title" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ color: 'var(--accent)', display: 'inline-flex' }}><Sparkle /></span> KI-Review deiner Prompts
        </h3>
        {last && <span className="small faint">zuletzt {relativeTime(last.createdAt)} · {last.prompts} Prompts · {last.via && last.via !== 'api' ? 'über dein Abo' : formatMoney(last.costUsd, m)}</span>}
      </div>
      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {isWeb ? (
          <div className="muted">
            {last
              ? 'Das letzte Review aus deiner Desktop-App. Ein neues startest du dort unter Analyse.'
              : 'Das KI-Review startest du in der Desktop-App unter Analyse. Das Ergebnis erscheint danach auch hier.'}
          </div>
        ) : !state.settings.analyzePrompts ? (
          <div className="muted">Die Prompt-Analyse ist in den Einstellungen ausgeschaltet.</div>
        ) : !r.ready ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center' }}>
            <span className="muted">
              Claude bewertet eine Stichprobe deiner letzten Prompts und zeigt dir an echten Beispielen, wie es besser geht. Das geht über Claude Code
              mit deinem Abo, über deinen eigenen Server oder mit einem API-Key. {r.hint}
            </span>
            <button className="btn" onClick={() => go('settings')}>Einrichten</button>
          </div>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center' }}>
            <span className="muted">
              {r.estimate
                ? r.via === 'api'
                  ? <>Sendet {r.estimate.prompts} Prompts aus dem Zeitraum an {r.estimate.model}. Kosten etwa {formatMoney(r.estimate.costUsd, m)}. Schlüssel, Tokens und E-Mail-Adressen werden vorher geschwärzt.</>
                  : <>Sendet {r.estimate.prompts} Prompts aus dem Zeitraum {r.via === 'server' ? 'an deinen Server, der sie' : 'an Claude Code, das sie'} über dein Claude-Abo bewerten lässt. Keine Extrakosten. Schlüssel, Tokens und E-Mail-Adressen werden vorher geschwärzt.</>
                : 'Im gewählten Zeitraum gibt es keine passenden Prompts.'}
              {r.preview.length > 0 && (
                <> <a href="#" style={{ color: 'var(--accent)', textDecoration: 'none' }} onClick={(e) => { e.preventDefault(); setShowPreview((v) => !v); }}>
                  {showPreview ? 'Vorschau ausblenden' : 'Was gesendet wird'}
                </a></>
              )}
            </span>
            <button className={`btn primary${r.running ? " working" : ""}`} disabled={r.running || !r.estimate} onClick={() => void bridge.runReview()}>
              {r.running ? 'Claude liest …' : last ? 'Neu bewerten' : 'Review starten'}
            </button>
          </div>
        )}
        {showPreview && (
          <div style={{ maxHeight: 220, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {r.preview.map((p, i) => <div key={i} className="review-before">{p}</div>)}
          </div>
        )}
        {r.error && <div className="small" style={{ color: 'var(--warn)' }}>{r.error}</div>}
        {last && (
          <>
            <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start' }}>
              <ScoreRing score={last.score} size={92} />
              <div style={{ flex: 1 }}>
                <p style={{ margin: '0 0 8px' }}>{last.summary}</p>
                <div className="small muted"><b style={{ color: 'var(--good)' }}>Läuft gut:</b> {last.strengths.join(' · ')}</div>
              </div>
            </div>
            {last.improvements.map((imp, i) => (
              <div key={i} style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                <div style={{ fontWeight: 600, marginBottom: 2 }}>{imp.title}</div>
                <div className="muted" style={{ marginBottom: 8 }}>{imp.problem}</div>
                <div className="grid-2" style={{ gap: 8 }}>
                  <div><div className="small faint" style={{ marginBottom: 4 }}>Vorher</div><div className="review-before">{imp.before}</div></div>
                  <div><div className="small faint" style={{ marginBottom: 4 }}>Besser</div><div className="review-after">{imp.after}</div></div>
                </div>
              </div>
            ))}
            {last.habits.length > 0 && (
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                <div className="label" style={{ marginBottom: 6 }}>Gewohnheiten für diese Woche</div>
                <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-2)' }}>{last.habits.map((h, i) => <li key={i}>{h}</li>)}</ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
