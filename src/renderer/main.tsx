import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AppState } from '../core/types';
import { bridge, isWeb } from './bridge';
import { webAuth } from './web';
import { Login } from './views/Login';
import { ConnectPage } from './views/Connect';
import './styles.css';
import { Dashboard } from './views/Dashboard';
import { Popover } from './views/Popover';

function WebGate() {
  const [auth, setAuth] = useState<'checking' | 'in' | 'out'>('checking');
  useEffect(() => {
    webAuth.onLoggedOut = () => setAuth('out');
    void webAuth.check().then((ok) => setAuth(ok ? 'in' : 'out')).catch(() => setAuth('out'));
  }, []);
  if (auth === 'checking') return null;
  if (auth === 'out') return <Login onDone={() => setAuth('in')} />;
  if (location.pathname === '/connect') return <ConnectPage />;
  return <App />;
}

function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [view, setView] = useState(() => location.hash.replace('#', '') || 'dashboard');

  useEffect(() => {
    void bridge.getState().then(setState);
    const off = bridge.onState(setState);
    const onHash = () => setView(location.hash.replace('#', '') || 'dashboard');
    window.addEventListener('hashchange', onHash);
    return () => {
      off();
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.platform = state?.platform ?? '';
    document.documentElement.dataset.view = view === 'popover' ? 'popover' : 'dashboard';
  }, [state?.platform, view]);

  if (!state) return null;
  return view === 'popover' ? <Popover state={state} /> : <Dashboard state={state} />;
}

createRoot(document.getElementById('root')!).render(isWeb ? <WebGate /> : <App />);
