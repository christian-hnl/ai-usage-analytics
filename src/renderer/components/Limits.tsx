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
        <span className="small faint" title="Anthropic dokumentiert diese Werte nicht offiziell; sie stammen aus derselben Quelle wie /usage in Claude Code.">Pro/Max · inoffizielle Quelle</span>
      </div>
      <div className="card-body limits" style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(2, state.limits.length)}, minmax(0, 1fr))`, gap: 24 }}>
        {state.limits.map((l) => <AccountLimits key={`${l.account}-${l.device ?? ''}`} l={l} />)}
      </div>
    </div>
  );
}
