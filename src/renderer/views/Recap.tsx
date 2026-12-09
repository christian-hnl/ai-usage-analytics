import type { ReactNode } from 'react';
import { formatDate, formatDuration, formatMoney, formatPct, formatTokens } from '../../core/format';
import { prettyModel } from '../../core/pricing';
import { TOKENS_PER_NOVEL, TOKENS_PER_PAGE } from '../../core/recap';
import type { AppState } from '../../core/types';
import { Counted } from '../components/Motion';
import { RangePicker } from '../components/RangePicker';
import { NoData, PageHead } from './Pages';

const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

/** Stunden für große Werte, sonst Std./Min. */
function hours(ms: number): string {
  const h = ms / 3_600_000;
  if (h >= 100) return `${Math.round(h).toLocaleString('de-DE')} Std.`;
  return formatDuration(ms);
}

const n = (v: number) => Math.round(v).toLocaleString('de-DE');

function Est({ title }: { title: string }) {
  return <span className="badge" title={title} style={{ marginLeft: 6, verticalAlign: 'middle' }}>geschätzt</span>;
}

function Tile({ label, value, sub, est }: { label: string; value: ReactNode; sub?: ReactNode; est?: string }) {
  return (
    <div className="card stat">
      <span className="label">{label}{est && <Est title={est} />}</span>
      <span className="big num"><Counted>{value}</Counted></span>
      <span className="small">{sub ?? <span className="faint">–</span>}</span>
    </div>
  );
}

function Fact({ title, value, note }: { title: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="fact">
      <div className="small muted">{title}</div>
      <div className="fact-value num">{value}</div>
      {note && <div className="small faint">{note}</div>}
    </div>
  );
}

const ACTIVE_NOTE = 'Aus den Zeitpunkten deiner Prompts und der Antworten: Pausen bis 5 Minuten zählen als aktiv, einzelne Momente als 1 Minute.';
const AI_NOTE = 'Je Prompt die Zeit bis zur letzten Antwort vor deinem nächsten Prompt, ohne Pausen über 5 Minuten. Nur für Werkzeuge, die Prompts protokollieren (nicht Cursor und API).';

export function RecapPage({ state }: { state: AppState }) {
  const { local, money: m } = state;
  const r = local.recap;
  const days = local.range.days;
  const novels = r.tokens.read / TOKENS_PER_NOVEL;
  const pages = r.tokens.written / TOKENS_PER_PAGE;
  const ratio = r.activeMs > 0 ? r.aiMs / r.activeMs : 0;

  return (
    <div className="page">
      <PageHead title="Rückblick" sub={<>{local.range.label} · was du und die KI zusammen geschafft habt</>}>
        <RangePicker state={state} />
      </PageHead>
      {!local.hasData ? <NoData state={state} /> : (
        <>
          <div className="grid-4">
            <Tile label="Prompts geschrieben" value={n(r.prompts)} sub={r.prompts ? <span className="faint">{n(r.promptChars)} Zeichen, Ø {n(r.promptChars / r.prompts)} pro Prompt</span> : undefined} />
            <Tile label="Deine aktive Zeit" value={hours(r.activeMs)} est={ACTIVE_NOTE} sub={<span className="faint">an {r.activeDays} von {days} Tagen</span>} />
            <Tile label="KI hat gearbeitet" value={hours(r.aiMs)} est={AI_NOTE} sub={r.activeMs ? <span className="faint">{formatPct(ratio)} deiner aktiven Zeit</span> : undefined} />
            <Tile label="Sessions" value={n(r.sessions)} sub={<span className="faint">{formatMoney(local.totals.cost, m)} · {formatTokens(r.tokens.total)} Tokens</span>} />
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-head"><h3 className="card-title">Rekorde</h3></div>
              <div className="card-body recap-facts">
                <Fact title="Längste Session" value={r.longestSession ? formatDuration(r.longestSession.ms) : '–'}
                  note={r.longestSession && <>{r.longestSession.project} · {formatDate(r.longestSession.start, { day: 'numeric', month: 'long' })}</>} />
                <Fact title="Stärkster Tag" value={r.biggestDay ? formatMoney(r.biggestDay.cost, m) : '–'}
                  note={r.biggestDay && <>{formatDate(r.biggestDay.date, { weekday: 'long', day: 'numeric', month: 'long' })} · {formatTokens(r.biggestDay.tokens)} Tokens</>} />
                <Fact title="Längste Serie" value={`${r.streak.longest} ${r.streak.longest === 1 ? 'Tag' : 'Tage'} am Stück`}
                  note={r.streak.current > 0 ? `Aktuell ${r.streak.current} ${r.streak.current === 1 ? 'Tag' : 'Tage'} in Folge` : 'Gerade keine laufende Serie'} />
                <Fact title="Deine Lieblingszeit" value={r.topHour !== null ? `${r.topHour}–${r.topHour + 1} Uhr` : '–'}
                  note={r.topWeekday !== null ? `Am meisten los: ${WEEKDAYS[r.topWeekday]}` : undefined} />
              </div>
            </div>
            <div className="card">
              <div className="card-head"><h3 className="card-title">Zum Staunen</h3><span className="badge" title="Faustregeln der App: ein Roman ≈ 120.000 Tokens, eine Buchseite ≈ 500 Tokens.">Faustregel</span></div>
              <div className="card-body recap-facts">
                <Fact title="Gelesen hat die KI" value={`≈ ${novels >= 10 ? n(novels) : novels.toFixed(1).replace('.', ',')} Romane`} note={`${formatTokens(r.tokens.read)} Tokens Kontext, Wiederholtes mitgezählt`} />
                <Fact title="Geschrieben hat die KI" value={`≈ ${n(pages)} Buchseiten`} note={`${formatTokens(r.tokens.written)} Tokens Antworten und Code`} />
                <Fact title="Lieblingsmodell" value={r.topModel ? prettyModel(r.topModel.model) : '–'} note={r.topModel && `${formatPct(r.topModel.share)} der Kosten`} />
                <Fact title="Meistgenutztes Werkzeug" value={r.topTool?.name ?? '–'} note={r.topTool && `${n(r.topTool.calls)} Aufrufe`} />
              </div>
            </div>
          </div>

          {r.byProvider.length > 0 && (
            <div className="card">
              <div className="card-head"><h3 className="card-title">Je Anbieter</h3><span className="small faint">aktive Zeit und KI-Zeit geschätzt</span></div>
              <div className="card-body" style={{ overflowX: 'auto' }}>
                <table className="list">
                  <thead><tr><th>Anbieter</th><th className="r">Prompts</th><th className="r">Sessions</th><th className="r">Aktive Zeit</th><th className="r">KI-Zeit</th><th className="r">Tokens</th><th className="r">Kosten</th></tr></thead>
                  <tbody>
                    {r.byProvider.map((p) => (
                      <tr key={p.name}>
                        <td>{p.name}</td>
                        <td className="r num">{p.prompts ? n(p.prompts) : '–'}</td>
                        <td className="r num">{n(p.sessions)}</td>
                        <td className="r num">{hours(p.activeMs)}</td>
                        <td className="r num">{p.aiMs ? hours(p.aiMs) : '–'}</td>
                        <td className="r num">{formatTokens(p.tokens)}</td>
                        <td className="r num">{formatMoney(p.cost, m)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <p className="small faint" style={{ margin: 0 }}>
            „Geschätzt“: Die Werkzeuge speichern keine Arbeitszeit. Die App leitet sie aus Zeitpunkten ab, siehe Hinweis an den Kacheln. Cursor und die
            API-Organisationen liefern keine Prompts, dort zählt nur die Zeit zwischen Anfragen.
          </p>
        </>
      )}
    </div>
  );
}
