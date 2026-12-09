import { useCountUp } from './Motion';
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { formatDate, formatMoney, formatTokens } from '../../core/format';
import type { DayBucket, Granularity, ModelFamily, Settings } from '../../core/types';

export const FAMILIES: { key: ModelFamily; label: string }[] = [
  { key: 'opus', label: 'Opus' },
  { key: 'sonnet', label: 'Sonnet' },
  { key: 'haiku', label: 'Haiku' },
  { key: 'fable', label: 'Fable' },
  { key: 'gpt', label: 'GPT' },
  { key: 'gemini', label: 'Gemini' },
  { key: 'other', label: 'Andere' },
];
export const familyColor = (f: ModelFamily) => `var(--s-${f})`;

type Money = Pick<Settings, 'currency' | 'eurRate'>;

/** Echte Breite eines Elements, damit SVG-Text und Punkte nicht verzerrt werden. */
function useWidth(ref: RefObject<HTMLElement | null>, fallback: number): number {
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => { if (el.clientWidth > 0) setW(Math.round(el.clientWidth)); };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/** Obergrenze, die sich in vier glatte Schritte teilen lässt (0, 5, 10, 15, 20 …). */
function niceMax(v: number): number {
  if (v <= 0) return 4;
  const raw = v / 4;
  const exp = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / exp;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * exp * 4;
}

function axisMoney(v: number, currency: string): string {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(v);
}

export function bucketLabel(b: DayBucket, long = false): string {
  const g: Granularity = b.unit ?? 'day';
  if (g === 'month') return formatDate(b.date, long ? { month: 'long', year: 'numeric' } : { month: 'short', year: '2-digit' });
  if (g === 'week') return long ? `Woche ab ${formatDate(b.date, { day: 'numeric', month: 'long' })}` : formatDate(b.date);
  return long ? formatDate(b.date, { weekday: 'short', day: 'numeric', month: 'long' }) : formatDate(b.date);
}

export interface Series {
  key: string;
  label: string;
  color: string;
  value: (b: DayBucket) => number;
}

/** Gestapeltes Säulendiagramm mit Hover-Tooltip. Werte sind bereits in Anzeige-Einheit. */
export function StackedBars({
  buckets, series, height = 220, axis, fmt, ariaLabel,
}: {
  buckets: DayBucket[];
  series: Series[];
  height?: number;
  axis: (v: number) => string;
  fmt: (v: number) => string;
  ariaLabel: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const width = useWidth(ref, 720);
  const pad = { l: 52, r: 8, t: 8, b: 24 };
  const used = series.filter((s) => buckets.some((b) => s.value(b) > 0));
  const totals = buckets.map((b) => used.reduce((a, s) => a + s.value(b), 0));
  const max = niceMax(Math.max(...totals, 0));
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const slot = iw / Math.max(1, buckets.length);
  const bw = Math.max(2, Math.min(28, slot * 0.62));
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const labelEvery = Math.ceil(buckets.length / Math.max(3, Math.floor(iw / 72)));
  const tip = hover !== null ? buckets[hover] : null;

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setHover(null)}>
      <svg key={`${buckets[0]?.date}-${buckets.length}`} viewBox={`0 0 ${width} ${height}`} style={{ height }} role="img" aria-label={ariaLabel}>
        <g className="grid">
          {ticks.map((t) => <line key={t} x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />)}
        </g>
        <g className="axis">
          {ticks.map((t) => <text key={t} x={pad.l - 8} y={y(t) + 3.5} textAnchor="end">{axis(t)}</text>)}
          {buckets.map((b, i) =>
            i % labelEvery === (buckets.length - 1) % labelEvery ? (
              <text key={b.date} x={pad.l + slot * i + slot / 2} y={height - 6} textAnchor="middle">{bucketLabel(b)}</text>
            ) : null,
          )}
        </g>
        {buckets.map((b, i) => {
          let acc = 0;
          const x = pad.l + slot * i + (slot - bw) / 2;
          return (
            <g key={b.date} className="bar-col" style={{ ['--i' as string]: i, ['--n' as string]: buckets.length }}>
              {used.map((s, k) => {
                const v = s.value(b);
                if (v <= 0) return null;
                const y0 = y(acc);
                acc += v;
                const y1 = y(acc);
                const isTop = used.slice(k + 1).every((o) => o.value(b) <= 0);
                const h = Math.max(0, y0 - y1 - (isTop ? 0 : 2)); // 2px Abstand zwischen Segmenten
                const r = isTop ? Math.min(4, bw / 2, h) : 0;
                const yTop = y1 + (isTop ? 0 : 2);
                return (
                  <path
                    key={s.key}
                    fill={s.color}
                    opacity={hover === null || hover === i ? 1 : 0.45}
                    d={`M${x},${yTop + h} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + bw - r} Q${x + bw},${yTop} ${x + bw},${yTop + r} V${yTop + h} Z`}
                  />
                );
              })}
            </g>
          );
        })}
        {buckets.map((b, i) => (
          <rect key={`hit-${b.date}`} x={pad.l + slot * i} y={pad.t} width={slot} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {tip && hover !== null && (
        <div
          className="tooltip"
          style={{
            left: `${Math.min(88, Math.max(12, ((pad.l + slot * hover + slot / 2) / width) * 100))}%`,
            top: Math.max(40, (y(totals[hover]) / height) * (ref.current?.clientHeight ?? height)),
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 6 }}>{bucketLabel(tip, true)}</div>
          {used.map((s) =>
            s.value(tip) > 0 ? (
              <div className="row" key={s.key}>
                <span><i className="dot" style={{ background: s.color }} />{s.label}</span>
                <span className="num">{fmt(s.value(tip))}</span>
              </div>
            ) : null,
          )}
          <div className="row" style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--border)', fontWeight: 600 }}>
            <span style={{ color: 'var(--text)' }}>Gesamt</span>
            <span className="num">{fmt(totals[hover])}</span>
          </div>
        </div>
      )}
      {used.length > 1 && (
        <div className="legend" style={{ marginTop: 10 }}>
          {used.map((s) => <span key={s.key}><i className="dot" style={{ background: s.color }} />{s.label}</span>)}
        </div>
      )}
    </div>
  );
}

/** Kosten pro Abschnitt nach Modellfamilie. */
export function CostBars({ days, money, height = 220 }: { days: DayBucket[]; money: Money; height?: number }) {
  const rate = money.currency === 'EUR' ? money.eurRate : 1;
  const series: Series[] = FAMILIES.map((f) => ({ key: f.key, label: f.label, color: familyColor(f.key), value: (b) => b.byFamily[f.key] * rate }));
  return (
    <StackedBars
      buckets={days} series={series} height={height} ariaLabel="Kosten pro Zeitabschnitt"
      axis={(v) => axisMoney(v, money.currency)} fmt={(v) => formatMoney(v / rate, money)}
    />
  );
}

/** Tokens pro Abschnitt nach Art (neu, Output, Cache schreiben, Cache lesen). */
export function TokenBars({ days, height = 200 }: { days: DayBucket[]; height?: number }) {
  const series: Series[] = [
    { key: 'cacheRead', label: 'Cache gelesen', color: 'var(--s-opus)', value: (b) => b.byType?.cacheRead ?? 0 },
    { key: 'cacheWrite', label: 'Cache geschrieben', color: 'var(--s-sonnet)', value: (b) => b.byType?.cacheWrite ?? 0 },
    { key: 'input', label: 'Neuer Input', color: 'var(--s-haiku)', value: (b) => b.byType?.input ?? 0 },
    { key: 'output', label: 'Output', color: 'var(--s-fable)', value: (b) => b.byType?.output ?? 0 },
  ];
  return <StackedBars buckets={days} series={series} height={height} ariaLabel="Tokens pro Zeitabschnitt" axis={formatTokens} fmt={formatTokens} />;
}

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/** Wochentag × Stunde, Farbintensität = Kosten (eine Farbe, hell → dunkel). */
export function Heatmap({ data, money }: { data: number[][]; money: Money }) {
  const [hover, setHover] = useState<[number, number] | null>(null);
  const max = Math.max(...data.flat(), 0.0001);
  return (
    <div className="heatmap" onMouseLeave={() => setHover(null)}>
      <div className="hm-grid">
        <span />
        {Array.from({ length: 24 }, (_, h) => <span key={h} className="hm-h">{h % 3 === 0 ? h : ''}</span>)}
        {data.map((row, d) => (
          <Row key={d}>
            <span className="hm-d">{WEEKDAYS[d]}</span>
            {row.map((v, h) => (
              <i
                key={h}
                onMouseEnter={() => setHover([d, h])}
                style={{ ['--k' as string]: d + h, background: v > 0 ? `color-mix(in srgb, var(--accent) ${Math.round(12 + (v / max) * 88)}%, var(--surface-2))` : 'var(--surface-2)' }}
                aria-label={`${WEEKDAYS[d]} ${h} Uhr: ${formatMoney(v, money)}`}
              />
            ))}
          </Row>
        ))}
      </div>
      <div className="small muted" style={{ marginTop: 8, minHeight: 18 }}>
        {hover ? `${WEEKDAYS[hover[0]]}, ${hover[1]}–${hover[1] + 1} Uhr: ${formatMoney(data[hover[0]][hover[1]], money)}` : 'Fahre über ein Feld für Details.'}
      </div>
    </div>
  );
}
const Row = ({ children }: { children: ReactNode }) => <>{children}</>;

/** Horizontale Balkenliste. */
export function BarList({ rows, fmt }: { rows: { label: ReactNode; value: number; note?: ReactNode }[]; fmt: (v: number) => string }) {
  const max = Math.max(...rows.map((r) => r.value), 0.0001);
  return (
    <div className="barlist">
      {rows.map((r, i) => (
        <div key={i} className="barlist-row">
          <span className="barlist-label">{r.label}</span>
          <span className="barlist-bar"><i style={{ width: `${(r.value / max) * 100}%`, ['--i' as string]: i }} /></span>
          <span className="num barlist-val">{fmt(r.value)}{r.note}</span>
        </div>
      ))}
    </div>
  );
}

/** Kleine Linie für die letzten Tage (Popover). */
export function Sparkline({ values, height = 36 }: { values: number[]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref, 300);
  const path = useMemo(() => {
    const max = Math.max(...values, 0.0001);
    const step = width / Math.max(1, values.length - 1);
    return values.map((v, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${(height - 3 - (v / max) * (height - 6)).toFixed(1)}`).join(' ');
  }, [values, height, width]);
  const last = values[values.length - 1] ?? 0;
  const max = Math.max(...values, 0.0001);
  return (
    <div ref={ref}>
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height, display: 'block', overflow: 'visible' }} aria-hidden>
      <path className="spark-area" d={`${path} L${width},${height} L0,${height} Z`} fill="var(--accent)" opacity={0.08} />
      <path className="spark-line" pathLength={1} d={path} fill="none" stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      <circle className="spark-dot" cx={width} cy={height - 3 - (last / max) * (height - 6)} r={3} fill="var(--accent)" />
    </svg>
    </div>
  );
}

/** Ring für den Effizienz-Score. */
export function ScoreRing({ score, size = 132 }: { score: number; size?: number }) {
  const r = size / 2 - 8;
  const c = 2 * Math.PI * r;
  const tone = score >= 75 ? 'var(--good)' : score >= 50 ? 'var(--accent)' : 'var(--warn)';
  const shown = Math.round(useCountUp(score, 1100));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Score ${score} von 100`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={8} />
      <circle
        className="ring-arc" cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone} strokeWidth={8} strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} style={{ ['--c' as string]: c }}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y="48%" textAnchor="middle" dominantBaseline="middle" fill="var(--text)" style={{ fontSize: size * 0.28, fontWeight: 600, letterSpacing: '-0.03em' }}>
        {shown}
      </text>
      <text x="50%" y="68%" textAnchor="middle" fill="var(--text-3)" style={{ fontSize: 11 }}>von 100</text>
    </svg>
  );
}

export function Meter({ value, projected, tone }: { value: number; projected?: number; tone?: 'good' | 'warn' | 'tip' }) {
  const v = Math.min(1, Math.max(0, value));
  const p = projected !== undefined ? Math.min(1, Math.max(v, projected)) : undefined;
  const color = tone === 'good' ? 'var(--good)' : tone === 'warn' ? 'var(--warn)' : undefined;
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      {p !== undefined && <b style={{ left: 0, width: `${p * 100}%` }} />}
      <i style={{ width: `${v * 100}%`, background: color }} />
    </div>
  );
}
