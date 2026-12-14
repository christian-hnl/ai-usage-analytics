import { useEffect, useRef, useState } from 'react';
import type { AppState, RangeSel } from '../../core/types';
import { bridge } from '../bridge';
import { DeviceSelect } from './DeviceSelect';
import { Calendar, Refresh } from './Icons';

const PRESETS: { id: RangeSel['preset']; label: string }[] = [
  { id: 'today', label: 'Heute' },
  { id: '7d', label: '7 T' },
  { id: '30d', label: '30 T' },
  { id: '90d', label: '90 T' },
  { id: 'year', label: 'Jahr' },
  { id: 'all', label: 'Gesamt' },
];

const iso = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Zeitraum-Auswahl: Schnellwahl plus eigener Zeitraum. Gilt für alle Ansichten. */
export function RangePicker({ state }: { state: AppState }) {
  const sel = state.settings.range;
  const r = state.local.range;
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(sel.from ?? iso(r.start));
  const [to, setTo] = useState(sel.to ?? iso(r.end - 1));
  const box = useRef<HTMLDivElement>(null);
  const first = state.local.stats.firstTs;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const set = (range: RangeSel) => void bridge.setSettings({ range });
  const names = state.accountNames;
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', position: 'relative' }} ref={box}>
      <DeviceSelect state={state} />
      {names.length > 1 && (
        <select className="account-select" aria-label="Konto" value={state.settings.accountFilter ?? ''}
          onChange={(e) => void bridge.setSettings({ accountFilter: e.target.value || null })}>
          <option value="">Alle Konten</option>
          {names.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      )}
      <div className="segmented" role="group" aria-label="Zeitraum">
        {PRESETS.map((p) => (
          <button key={p.id} aria-pressed={sel.preset === p.id} onClick={() => set({ preset: p.id })} title={p.id === 'all' ? 'Seit den ersten Daten' : undefined}>
            {p.label}
          </button>
        ))}
        <button aria-pressed={sel.preset === 'custom'} onClick={() => setOpen((o) => !o)} title="Eigenen Zeitraum wählen">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Calendar size={13} /> {sel.preset === 'custom' ? r.label : 'Eigener'}
          </span>
        </button>
      </div>
      <button className="icon-btn" title="Aktualisieren" onClick={() => void bridge.refresh()}><Refresh /></button>
      {open && (
        <div className="popover-card" role="dialog" aria-label="Eigener Zeitraum">
          <div className="label" style={{ marginBottom: 8 }}>Eigener Zeitraum</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input className="input" type="date" value={from} min={first ? iso(first) : undefined} max={to} onChange={(e) => setFrom(e.target.value)} />
            <span className="muted">bis</span>
            <input className="input" type="date" value={to} min={from} max={iso(Date.now())} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12, gap: 8 }}>
            <span className="small faint">{first ? `Daten ab ${new Date(first).toLocaleDateString('de-DE')}` : ''}</span>
            <button
              className="btn primary"
              disabled={!from || !to}
              onClick={() => {
                set({ preset: 'custom', from, to });
                setOpen(false);
              }}
            >
              Anwenden
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
