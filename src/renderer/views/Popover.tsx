import { useLayoutEffect, useRef } from 'react';
import { LimitsCompact } from '../components/Limits';
import { Counted } from '../components/Motion';
import { fillAmount, formatDuration, formatMoney, formatPct, formatTime, formatTokens, relativeTime } from '../../core/format';
import type { AppState } from '../../core/types';
import { bridge, isDemo } from '../bridge';
import { Meter, Sparkline } from '../components/Charts';
import { Bulb, Expand, Logo, Power, Refresh } from '../components/Icons';
import { UpdateBanner } from '../components/Update';
import { DeviceSelect } from '../components/DeviceSelect';

export function Popover({ state }: { state: AppState }) {
  const { local, api, settings } = state;
  const money = state.money;
  const today = local.today.cost;
  const yest = local.yesterday.cost;
  const delta = yest > 0 ? (today - yest) / yest : null;
  const last14 = local.last14;
  const block = local.currentBlock;
  const now = Date.now();
  const topTip = local.efficiency.insights.find((i) => i.tone !== 'good') ?? local.efficiency.insights[0];

  const popRef = usePopoverFit();

  return (
    <div className="pop" ref={popRef}>
      <div className="pop-head">
        <div className="title"><span style={{ color: 'var(--accent)', display: 'inline-flex' }}><Logo /></span> AI Usage Analytics</div>
        <div style={{ display: 'flex', gap: 2 }}>
          <button className="icon-btn" title="Aktualisieren" onClick={() => void bridge.refresh()}><Refresh /></button>
          <button className="icon-btn" title="Dashboard öffnen" onClick={() => void bridge.openDashboard()}><Expand /></button>
        </div>
      </div>

      <div className="pop-body">
        <DeviceSelect state={state} compact />
        {!local.hasData ? (
          <div className="empty" style={{ padding: '32px 8px' }}>
            <Logo size={28} />
            <h3>Noch keine Nutzungsdaten</h3>
            <p className="small">Sobald du Claude Code, Codex oder Gemini CLI verwendest, erscheinen hier deine Kosten und Tokens.</p>
          </div>
        ) : (
          <>
            <UpdateBanner update={state.update} compact />
            {isDemo && <div className="demo-banner">Vorschau mit Demo-Daten</div>}
            <div className="pop-hero">
              <div>
                <div className="label">Heute</div>
                <div className="big num"><Counted>{formatMoney(today, money)}</Counted></div>
                <div className="small muted">
                  {formatTokens(local.today.total)} Tokens · {local.today.messages} Antworten
                </div>
              </div>
              {delta !== null && (
                <span className={`badge ${delta > 0.1 ? 'warn' : delta < -0.1 ? 'good' : ''}`} title="Im Vergleich zu gestern">
                  {delta > 0 ? '+' : ''}{Math.round(delta * 100)} % zu gestern
                </span>
              )}
            </div>

            <div>
              <div className="row small" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span className="muted">Letzte 14 Tage</span>
                <span className="num">{formatMoney(last14.reduce((a, d) => a + d.cost, 0), money)}</span>
              </div>
              <Sparkline values={last14.map((d) => d.cost)} />
            </div>

            {state.limits.length > 0 && (
              <div className="pop-section">
                <div className="row"><span className="label">Abo-Limits</span><span className="small faint">live aus Claude Code / Codex</span></div>
                <LimitsCompact limits={state.limits} />
              </div>
            )}

            <div className="pop-section">
              <div className="row">
                <span className="label">5-Stunden-Fenster</span>
                {block ? (
                  <span className="small muted nowrap"><i className="live-dot" aria-hidden />bis {formatTime(block.end)}</span>
                ) : (
                  <span className="small faint">nicht aktiv</span>
                )}
              </div>
              {block ? (
                <>
                  <Meter
                    value={local.maxBlockCost ? block.totals.cost / local.maxBlockCost : (now - block.start) / (block.end - block.start)}
                    projected={local.maxBlockCost ? block.projectedCost / local.maxBlockCost : undefined}
                  />
                  <div className="kv">
                    <div><span className="small muted">Bisher</span><b className="num">{formatMoney(block.totals.cost, money)}</b></div>
                    <div><span className="small muted">Pro Stunde</span><b className="num">{formatMoney(block.burnRate, money)}</b></div>
                    <div><span className="small muted">Prognose</span><b className="num">{formatMoney(block.projectedCost, money)}</b></div>
                  </div>
                  <div className="small muted">Endet in {formatDuration(block.end - now)}</div>
                  {local.maxBlockCost > 0 && (
                    <div className="small faint">Balken im Verhältnis zu deinem bisher teuersten Fenster ({formatMoney(local.maxBlockCost, money)}).</div>
                  )}
                </>
              ) : (
                <div className="small muted">Das nächste Fenster startet mit deiner nächsten Anfrage.</div>
              )}
            </div>

            <div className="pop-section">
              <div className="row">
                <span className="label">Effizienz</span>
                <span className="small muted">Cache-Quote {formatPct(local.efficiency.cacheHitRate)}</span>
              </div>
              <div className="row">
                <span className="big num" style={{ fontSize: 22 }}>{local.efficiency.score}<span className="small faint"> / 100</span></span>
                <span className="small muted">gespart durch Cache: {formatMoney(local.efficiency.cacheSavings, money)}</span>
              </div>
              {topTip && (
                <div className="small" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                  <span style={{ color: 'var(--accent)', marginTop: 1 }}><Bulb size={14} /></span>
                  <span>
                    <b style={{ fontWeight: 600 }}>{topTip.title}</b>{' '}
                    <a href="#" className="muted" onClick={(e) => { e.preventDefault(); void bridge.openDashboard('analysis'); }} style={{ color: 'var(--accent)', textDecoration: 'none' }} title={fillAmount(topTip.body, topTip.amount, money)}>
                      Mehr →
                    </a>
                  </span>
                </div>
              )}
            </div>

            {api.configured && (
              <div className="pop-section">
                <div className="row">
                  <span className="label">API-Organisation · {local.range.label}</span>
                  <span className="num" style={{ fontWeight: 600 }}>{api.error ? '–' : formatMoney(api.range.cost, money)}</span>
                </div>
                <div className="small faint">
                  {api.error ? 'Abruf fehlgeschlagen. Details im Dashboard.' : api.fetchedAt ? `Stand ${relativeTime(api.fetchedAt)} · Daten bis zu 24 Std. verzögert` : 'Wird geladen …'}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="pop-foot">
        <button className="btn ghost small" onClick={() => void bridge.openDashboard()}>Dashboard öffnen</button>
        <span className="small faint">Kosten als API-Gegenwert</span>
        <button className="icon-btn" title="Beenden" onClick={() => void bridge.quit()}><Power size={15} /></button>
      </div>
    </div>
  );
}

/**
 * Misst, wie hoch der Popover-Inhalt wirklich ist, und lässt das Fenster mitwachsen.
 * Sonst verschwinden untere Abschnitte (z. B. Effizienz) ohne Hinweis hinter dem Fuß,
 * sobald Abo-Limits, ein Update-Hinweis oder mehrere Konten dazukommen.
 */
function usePopoverFit() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const pop = ref.current;
    const body = pop?.querySelector<HTMLElement>('.pop-body');
    if (!pop || !body) return;
    let last = 0;
    const fit = () => {
      const kids = [...body.children] as HTMLElement[];
      const lastKid = kids[kids.length - 1];
      // offsetTop statt getBoundingClientRect: unabhängig von Einblend-Animationen (transform).
      const content = lastKid ? lastKid.offsetTop + lastKid.offsetHeight + parseFloat(getComputedStyle(body).paddingBottom) : 0;
      const want = Math.ceil(pop.offsetHeight - body.clientHeight + content);
      if (Math.abs(want - last) <= 1) return;
      last = want;
      void bridge.fitPopover(want);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(pop);
    for (const k of body.children) ro.observe(k);
    const mo = new MutationObserver(() => {
      for (const k of body.children) ro.observe(k);
      fit();
    });
    mo.observe(body, { childList: true });
    fit();
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);
  return ref;
}
