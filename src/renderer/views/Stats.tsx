import { Counted } from '../components/Motion';
import type { ReactNode } from 'react';
import { formatMoney, formatPct, formatTokens } from '../../core/format';
import { familyOf, prettyModel } from '../../core/pricing';
import type { AppState } from '../../core/types';
import { BarList, CostBars, familyColor, Heatmap, TokenBars } from '../components/Charts';
import { RangePicker } from '../components/RangePicker';
import { NoData, PageHead } from './Pages';

function Delta({ cur, prev, invert = false }: { cur: number; prev: number | undefined; invert?: boolean }) {
  if (prev === undefined) return null;
  if (prev === 0) return cur > 0 ? <span className="kpi-delta faint">neu im Zeitraum</span> : null;
  const d = (cur - prev) / prev;
  const up = d > 0;
  const cls = Math.abs(d) < 0.05 ? 'faint' : (up !== invert ? 'up' : 'down');
  return <span className={`kpi-delta ${cls}`}>{up ? '↑' : '↓'} {Math.abs(Math.round(d * 100))} % zum Vorzeitraum</span>;
}

function Kpi({ label, value, delta }: { label: string; value: ReactNode; delta?: ReactNode }) {
  return (
    <div className="card stat">
      <span className="label">{label}</span>
      <span className="big num"><Counted>{value}</Counted></span>
      <span className="small">{delta ?? <span className="faint">–</span>}</span>
    </div>
  );
}

export function StatsPage({ state }: { state: AppState }) {
  const { local, money: m } = state;
  const st = local.stats;
  const prev = st.previous ?? undefined;
  const unit = st.granularity === 'day' ? 'Tag' : st.granularity === 'week' ? 'Woche' : 'Monat';
  const since = st.firstTs ? new Date(st.firstTs).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
  const cmdTotal = st.commands.reduce((a, c) => a + c.count, 0);

  return (
    <div className="page">
      <PageHead title="Statistik" sub={<>{local.range.label}{since && <> · Daten seit {since}</>} · je Balken ein {unit}</>}>
        <RangePicker state={state} />
      </PageHead>
      {!local.hasData ? <NoData state={state} /> : (
        <>
          <div className="grid-4">
            <Kpi label="Kosten" value={formatMoney(st.current.cost, m)} delta={<Delta cur={st.current.cost} prev={prev?.cost} />} />
            <Kpi label="Tokens" value={formatTokens(st.current.tokens)} delta={<Delta cur={st.current.tokens} prev={prev?.tokens} />} />
            <Kpi label="Prompts" value={st.current.prompts.toLocaleString('de-DE')} delta={<Delta cur={st.current.prompts} prev={prev?.prompts} invert />} />
            <Kpi
              label="Sessions"
              value={st.current.sessions.toLocaleString('de-DE')}
              delta={<span className="faint">{st.current.activeDays} von {st.current.days} Tagen aktiv</span>}
            />
          </div>

          <div className="card">
            <div className="card-head"><h3 className="card-title">Kosten nach Modell</h3><span className="small faint">pro {unit}</span></div>
            <div className="card-body"><CostBars days={st.buckets} money={m} /></div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3 className="card-title">Tokens nach Art</h3>
              <span className="small faint">Cache-Quote {formatPct(local.efficiency.cacheHitRate)}</span>
            </div>
            <div className="card-body"><TokenBars days={st.buckets} /></div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-head"><h3 className="card-title">Wann du arbeitest</h3><span className="small faint">Kosten nach Wochentag und Uhrzeit</span></div>
              <div className="card-body"><Heatmap data={st.heatmap} money={m} /></div>
            </div>
            <div className="card">
              <div className="card-head"><h3 className="card-title">Modelle</h3></div>
              <div className="card-body">
                <BarList
                  rows={local.models.slice(0, 8).map((r) => ({
                    label: <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><i className="dot" style={{ background: familyColor(familyOf(r.key)) }} />{prettyModel(r.key)}</span>,
                    value: r.cost,
                  }))}
                  fmt={(v) => formatMoney(v, m)}
                />
                <div className="small faint" style={{ marginTop: 12 }}>Subagenten: {formatPct(st.subagentShare)} der Kosten</div>
              </div>
            </div>
          </div>

          <div className="grid-3">
            <div className="card">
              <div className="card-head"><h3 className="card-title">Tools</h3><span className="small faint">Aufrufe · Fehler</span></div>
              <div className="card-body">
                {st.tools.length ? (
                  <BarList
                    rows={st.tools.slice(0, 8).map((t) => ({
                      label: t.name,
                      value: t.calls,
                      note: t.errors ? <span style={{ color: 'var(--warn)' }}> · {t.errors}</span> : null,
                    }))}
                    fmt={(v) => v.toLocaleString('de-DE')}
                  />
                ) : <span className="muted small">Keine Tool-Aufrufe im Zeitraum.</span>}
              </div>
            </div>
            <div className="card">
              <div className="card-head"><h3 className="card-title">Sessionlänge</h3><span className="small faint">Prompts</span></div>
              <div className="card-body">
                <BarList rows={st.sessionLengths.map((b) => ({ label: b.label, value: b.count }))} fmt={(v) => `${v}×`} />
              </div>
            </div>
            <div className="card">
              <div className="card-head"><h3 className="card-title">Prompts & Steuerung</h3></div>
              <div className="card-body">
                <div className="facts">
                    <div className="facts-row"><span>Ø Länge</span><span className="facts-val">{Math.round(st.prompts.avgLen).toLocaleString('de-DE')} Zeichen</span></div>
                    <div className="facts-row"><span>Median</span><span className="facts-val">{Math.round(st.prompts.medianLen).toLocaleString('de-DE')} Zeichen</span></div>
                    <div className="facts-row"><span>Mit Datei oder Material</span><span className="facts-val">{st.prompts.withFileRef.toLocaleString('de-DE')}</span></div>
                    <div className="facts-row"><span>Korrekturen</span><span className="facts-val">{st.prompts.corrections.toLocaleString('de-DE')}</span></div>
                    <div className="facts-row"><span>Unterbrechungen (Esc)</span><span className="facts-val">{st.prompts.interrupts.toLocaleString('de-DE')}</span></div>
                    <div className="facts-row"><span>Kompaktierungen</span><span className="facts-val">{st.compacts.auto} auto · {st.compacts.manual} selbst</span></div>
                    <div className="facts-row"><span>Befehle</span><span className="facts-val">{cmdTotal ? st.commands.slice(0, 2).map((c) => `${c.name} ${c.count}×`).join(' · ') : '–'}</span></div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
