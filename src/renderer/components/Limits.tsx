import { Fragment } from 'react';
import type { AppState, LimitWindow, SubscriptionLimits } from '../../core/types';
import { relativeTime } from '../../core/format';
import { Meter } from './Charts';

function resetText(ts: number | null): string {
  if (!ts) return '';
  const ms = ts - Date.now();
  if (ms <= 0) return 'wird zurückgesetzt';
  const h = Math.floor(ms / 3_600_000);
  if (h >= 24) return `zurück ${new Date(ts).toLocaleDateString('de-DE', { weekday: 'short' })} ${new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
  const m = Math.round((ms % 3_600_000) / 60_000);
  return `zurück in ${h ? `${h} Std. ` : ''}${m} Min.`;
}

function Line({ label, w }: { label: string; w: LimitWindow | null }) {
  if (!w) return null;
  const tone = w.pct >= 80 ? 'warn' : w.pct >= 60 ? 'tip' : 'good';
  return (
    <div>
      <div className="limit-line">
        <span className="small muted">{label}</span>
        <Meter value={w.pct / 100} tone={tone === 'tip' ? undefined : tone} />
        <span className="num small" style={{ textAlign: 'right', fontWeight: 600 }}>{Math.round(w.pct)} %</span>
      </div>
      {w.resetsAt && <div className="small faint" style={{ marginLeft: 102, marginTop: 2 }}>{resetText(w.resetsAt)}</div>}
    </div>
  );
}

export function AccountLimits({ l, compact = false }: { l: SubscriptionLimits; compact?: boolean }) {
  return (
    <div className="limit-acc">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontWeight: 600 }}>{l.account}{l.plan && <span className="badge" style={{ marginLeft: 8 }}>{l.plan}</span>}</span>
        <span className="small faint">{l.device ? `${l.device} · ` : ''}{relativeTime(l.fetchedAt)}</span>
      </div>
      {l.error ? (
        <div className="small" style={{ color: 'var(--warn)' }}>{l.error}</div>
      ) : (
        <>
          <Line label="5 Stunden" w={l.fiveHour} />
          <Line label="Woche" w={l.sevenDay} />
          {!compact && <Line label="Woche Opus" w={l.sevenDayOpus} />}
          {!compact && <Line label="Woche Sonnet" w={l.sevenDaySonnet} />}
        </>
      )}
    </div>
  );
}

/** Karte mit den Abo-Limits aller Konten. */
export function LimitsCard({ state }: { state: AppState }) {
  if (!state.limits.length) return null;
  return (
    <div className="card">
      <div className="card-head">
        <h3 className="card-title">Abo-Limits</h3>
        <span className="small faint" title="Claude Code gibt diese Werte offiziell an seine Statuszeile weiter, Codex schreibt sie in seine Sitzungsdateien.">aus Claude Code und Codex</span>
      </div>
      <div className="card-body limits" style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(2, state.limits.length)}, minmax(0, 1fr))`, gap: 24 }}>
        {state.limits.map((l) => <AccountLimits key={`${l.account}-${l.device ?? ''}`} l={l} />)}
      </div>
      <div className="card-body small faint" style={{ paddingTop: 0 }}>
        Die Limits enthalten auch deine Chats auf claude.ai bzw. in ChatGPT. Sie aktualisieren sich, sobald Claude Code oder Codex das nächste Mal antwortet. Kosten und Tokens zählt die App nur für Claude Code, Codex und Gemini CLI, denn Chats im Browser oder in den Chat-Apps schreiben keine Protokolle auf deinen Rechner.
      </div>
    </div>
  );
}

/** Popover: eine Zeile pro Konto mit 5-Stunden- und Wochenlimit. */
export function LimitsCompact({ limits }: { limits: SubscriptionLimits[] }) {
  const cell = (label: string, w: LimitWindow | null) => {
    if (!w) return <div className="cell" />;
    const tone = w.pct >= 80 ? 'warn' : w.pct >= 60 ? undefined : 'good';
    return (
      <div className="cell" title={resetText(w.resetsAt)}>
        <div className="top"><span>{label}</span><b>{Math.round(w.pct)} %</b></div>
        <Meter value={w.pct / 100} tone={tone} />
      </div>
    );
  };
  return (
    <div className="lim-compact">
      {limits.map((l) => (
        <Fragment key={`${l.account}-${l.device ?? ''}`}>
          <span className="name" title={l.device ? `von ${l.device}` : undefined}>{l.account}</span>
          {l.error ? <span className="err">{l.error}</span> : <>{cell('5 Std.', l.fiveHour)}{cell('Woche', l.sevenDay)}</>}
        </Fragment>
      ))}
    </div>
  );
}
