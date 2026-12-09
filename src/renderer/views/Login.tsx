import { useState } from 'react';
import { Logo } from '../components/Icons';
import { webAuth } from '../web';

export function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await webAuth.login(pw);
    setBusy(false);
    if (err) setError(err);
    else onDone();
  }

  return (
    <div className="login">
      <form className="card login-card" onSubmit={(e) => void submit(e)}>
        <div className="brand" style={{ padding: 0, marginBottom: 4 }}><Logo size={22} /> AI Usage Analytics</div>
        <p className="muted" style={{ margin: '0 0 18px' }}>Melde dich an, um deine Claude-Nutzung zu sehen.</p>
        <label className="label" htmlFor="pw">Passwort</label>
        <input id="pw" className="input" type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} style={{ width: '100%', margin: '6px 0 14px' }} />
        {error && <div className="small" style={{ color: 'var(--warn)', marginBottom: 12 }}>{error}</div>}
        <button className="btn primary" type="submit" disabled={!pw || busy} style={{ width: '100%', justifyContent: 'center' }}>{busy ? 'Prüfe …' : 'Anmelden'}</button>
      </form>
    </div>
  );
}
