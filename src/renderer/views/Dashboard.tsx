import { useEffect, useState, type ReactNode } from 'react';
import type { AppState } from '../../core/types';
import { bridge, isDemo, isWeb } from '../bridge';
import { relativeTime } from '../../core/format';
import { webAuth } from '../web';
import { Chart, Cloud, Folder, Gear, Home, List, Logo, Spark, Sparkle } from '../components/Icons';
import { AnalysisPage } from './Analysis';
import { ApiPage, OverviewPage, ProjectsPage, SessionsPage } from './Pages';
import { StatsPage } from './Stats';
import { RecapPage } from './Recap';
import { SettingsPage } from './Settings';
import { UpdateBanner } from '../components/Update';

const NAV: { id: string; label: string; icon: ReactNode }[] = [
  { id: 'overview', label: 'Übersicht', icon: <Home /> },
  { id: 'stats', label: 'Statistik', icon: <Chart /> },
  { id: 'recap', label: 'Rückblick', icon: <Sparkle /> },
  { id: 'analysis', label: 'Analyse', icon: <Spark /> },
  { id: 'projects', label: 'Projekte', icon: <Folder /> },
  { id: 'sessions', label: 'Sessions', icon: <List /> },
  { id: 'api', label: 'API-Organisation', icon: <Cloud /> },
  { id: 'settings', label: 'Einstellungen', icon: <Gear /> },
];

export function Dashboard({ state }: { state: AppState }) {
  const [page, setPage] = useState(() => new URLSearchParams(location.search).get('page') ?? 'overview');
  useEffect(() => bridge.onNavigate((v) => {
    const id = v === 'efficiency' ? 'analysis' : v;
    if (NAV.some((n) => n.id === id)) setPage(id);
  }), []);

  return (
    <div className="app">
      <nav className="sidebar" aria-label="Hauptnavigation">
        <div className="brand"><Logo size={20} /><span className="brand-text">AI Usage Analytics</span></div>
        {NAV.filter((n) => !(isWeb && n.id === 'api')).map((n) => (
          <button key={n.id} className="nav-item" title={n.label} aria-current={page === n.id ? 'page' : undefined} onClick={() => setPage(n.id)}>
            {n.icon}
            <span className="nav-label">{n.label}</span>
          </button>
        ))}
        <div className="foot">
          {isWeb ? (
            <>
              {state.local.sources.length === 0
                ? 'Noch kein Gerät verbunden'
                : <>Synchronisiert von {state.local.sources.length} {state.local.sources.length === 1 ? 'Gerät' : 'Geräten'}
                  {state.sync.lastSync && <><br />aktualisiert {relativeTime(state.sync.lastSync)}</>}</>}
              {state.sync.error && <><br /><span style={{ color: 'var(--warn)' }}>{state.sync.error}</span></>}
              <div style={{ marginTop: 4 }}>Version {state.version}</div>
              <button className="btn ghost" style={{ marginTop: 8, marginLeft: -10 }} onClick={() => void webAuth.logout()}>Abmelden</button>
            </>
          ) : (
            <>
              <div className="status-line" title={state.sync.error ?? undefined}>
                <i className={`status-dot ${state.sync.configured ? (state.sync.error ? 'err' : 'ok') : ''}`} />
                {state.sync.configured
                  ? state.sync.error ? 'Sync gestört' : `Synchronisiert${state.sync.lastSync ? ` ${relativeTime(state.sync.lastSync)}` : ''}`
                  : 'Nur auf diesem Rechner'}
              </div>
              <div style={{ marginTop: 4 }}>{isDemo ? 'Vorschau mit Demo-Daten' : `Version ${state.version}`}</div>
              {state.update.available && <div style={{ marginTop: 10 }}><UpdateBanner update={state.update} compact /></div>}
            </>
          )}
        </div>
      </nav>
      <main className="main" key={page}>
        {page === 'overview' && <OverviewPage state={state} go={setPage} />}
        {page === 'stats' && <StatsPage state={state} />}
        {page === 'recap' && <RecapPage state={state} />}
        {page === 'analysis' && <AnalysisPage state={state} go={setPage} />}
        {page === 'projects' && <ProjectsPage state={state} />}
        {page === 'sessions' && <SessionsPage state={state} />}
        {page === 'api' && <ApiPage state={state} go={setPage} />}
        {page === 'settings' && <SettingsPage state={state} />}
      </main>
    </div>
  );
}
