import { useEffect, useRef, useState, type ReactNode } from 'react';

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t: number) => 1 - Math.pow(1 - t, 4);

/** Zählt eine Zahl weich hoch, ausgehend vom vorherigen Wert. */
export function useCountUp(target: number, ms = 900): number {
  const [v, setV] = useState(reduced() ? target : 0);
  const from = useRef(reduced() ? target : 0);
  useEffect(() => {
    if (reduced() || !Number.isFinite(target)) {
      setV(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const cur = a + (target - a) * ease(t);
      setV(cur);
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      from.current = target;
    };
  }, [target, ms]);
  return v;
}

/** Findet die erste Zahl in einem deutsch formatierten Text („1.332,50 €“, „326 Mio.“, „87“). */
const NUM_RE = /-?\d{1,3}(?:\.\d{3})+(?:,\d+)?|-?\d+(?:,\d+)?/;

export function parseGerman(text: string): { value: number; decimals: number; grouped: boolean; index: number; length: number } | null {
  const m = NUM_RE.exec(text);
  if (!m) return null;
  const raw = m[0];
  const decimals = raw.includes(',') ? raw.split(',')[1]!.length : 0;
  return { value: Number(raw.replace(/\./g, '').replace(',', '.')), decimals, grouped: raw.includes('.') || Math.abs(Number(raw.replace(/\./g, '').replace(',', '.'))) >= 1000, index: m.index, length: raw.length };
}

/** Text mit Zahl, deren Wert beim Erscheinen und bei Änderungen hochzählt; Format und Einheit bleiben erhalten. */
export function CountText({ text }: { text: string }) {
  const p = parseGerman(text);
  const v = useCountUp(p?.value ?? 0);
  if (!p) return <>{text}</>;
  const shown = v.toLocaleString('de-DE', { minimumFractionDigits: p.decimals, maximumFractionDigits: p.decimals, useGrouping: p.grouped });
  return <>{text.slice(0, p.index)}{shown}{text.slice(p.index + p.length)}</>;
}

/** Zählt bei Text hoch, alles andere wird unverändert gezeigt. */
export function Counted({ children }: { children: ReactNode }) {
  return typeof children === 'string' ? <CountText text={children} /> : typeof children === 'number' ? <CountText text={children.toLocaleString('de-DE')} /> : <>{children}</>;
}
