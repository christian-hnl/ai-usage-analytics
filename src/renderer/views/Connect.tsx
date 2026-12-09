import { useState } from 'react';
import { Logo } from '../components/Icons';
import { webAuth } from '../web';

/** Seite, die die Desktop-App im Browser öffnet: nach dem Login ein Gerät mit einem Klick verbinden. */
export function ConnectPage() {
  const q = new URLSearchParams(location.search);
  const port = Number(q.get('port'));
  const state = q.get('state') ?? '';
  const name = (q.get('name') ?? 'Neues Gerät').slice(0, 60);
  const valid = Number.isInteger(port) && port >= 1024 && port <= 65535 && /^[A-Za-z0-9_-]{16,64}$/.test(state);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      const res = await webAuth.createDevice(name);
      setDone(true);
      location.href = `http://127.0.0.1:${port}/callback?state=${encodeURIComponent(state)}&token=${encodeURIComponent(res.token)}`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="card login-card">
        <div className="brand" style={{ padding: 0, marginBottom: 8 }}><Logo size={22} /> AI Usage Analytics</div>
        {!valid ? (
          <p className="muted">Dieser Link ist unvollständig. Starte die Verbindung bitte erneut in der Desktop-App unter Einstellungen → Synchronisieren.</p>
        ) : done ? (
          <p>Verbunden. Du kannst dieses Fenster schließen und zur App zurückkehren.</p>
        ) : (
          <>
            <h3 style={{ margin: '4px 0 6px' }}>„{name}“ verbinden?</h3>
            <p className="muted" style={{ marginTop: 0 }}>
              Die Desktop-App auf diesem Rechner lädt dann ihre Nutzungsdaten auf deinen Server und sieht die Daten deiner anderen Geräte.
              Bestätige nur, wenn du die Verbindung gerade selbst in der App gestartet hast.
            </p>
            {error && <div className="small" style={{ color: 'var(--warn)', marginBottom: 12 }}>{error}</div>}
            <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }} disabled={busy} onClick={() => void connect()}>
              {busy ? 'Verbinde …' : 'Verbinden'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
