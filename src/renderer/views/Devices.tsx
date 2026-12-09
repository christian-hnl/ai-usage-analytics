import { useEffect, useState } from 'react';
import { formatDate, relativeTime } from '../../core/format';
import type { DeviceInfo } from '../../core/rows';
import { webAuth } from '../web';

/** Geräteverwaltung der Web-Version: Geräte-Codes für die Desktop-Apps erzeugen und widerrufen. */
export function DevicesCard() {
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () => webAuth.devices().then(setDevices).catch((e: Error) => setError(e.message));
  useEffect(() => { void reload(); }, []);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const res = await webAuth.createDevice(name.trim());
      setCreated({ name: res.device.name, token: res.token });
      setName('');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  async function remove(d: DeviceInfo) {
    const withData = window.confirm(`„${d.name}“ trennen.\n\nOK: auch die hochgeladenen Daten dieses Geräts löschen.\nAbbrechen: nur den Geräte-Code widerrufen, Daten bleiben.`);
    await webAuth.deleteDevice(d.id, withData).catch((e: Error) => setError(e.message));
    await reload();
  }

  return (
    <div className="card"><div className="card-body">
      <div className="settings-row">
        <div>
          <h4>Geräte</h4>
          <p>Jede Desktop-App lädt ihre Daten mit einem eigenen Geräte-Code hoch. Erzeuge hier einen Code und trage ihn in der Desktop-App unter Einstellungen → Synchronisieren ein.</p>
        </div>
      </div>
      {devices && devices.length > 0 && (
        <table className="list" style={{ marginBottom: 12 }}>
          <thead><tr><th>Gerät</th><th className="r">Einträge</th><th className="r">Zuletzt gesehen</th><th /></tr></thead>
          <tbody>
            {devices.map((d) => (
              <tr key={d.id}>
                <td>{d.name}<div className="small faint">seit {formatDate(d.createdAt)}</div></td>
                <td className="r">{d.entries.toLocaleString('de-DE')}</td>
                <td className="r">{d.lastSeen ? relativeTime(d.lastSeen) : 'noch nie'}</td>
                <td className="r"><button className="btn ghost" onClick={() => void remove(d)}>Trennen</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {devices && devices.length === 0 && <p className="muted" style={{ marginTop: 0 }}>Noch kein Gerät verbunden.</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <input className="input" style={{ flex: 1 }} placeholder="Name, z. B. MacBook Pro oder Büro-PC" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary" disabled={!name.trim() || busy} onClick={() => void add()}>Code erzeugen</button>
      </div>
      {created && (
        <div style={{ marginTop: 14 }}>
          <div className="small" style={{ marginBottom: 6 }}>
            Geräte-Code für <b>{created.name}</b>. Er wird nur jetzt angezeigt, kopiere ihn in die Desktop-App:
          </div>
          <div className="token-box">{created.token}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn" onClick={() => void navigator.clipboard.writeText(created.token)}>Kopieren</button>
            <button className="btn ghost" onClick={() => setCreated(null)}>Fertig</button>
          </div>
        </div>
      )}
      {error && <div className="small" style={{ color: 'var(--warn)', marginTop: 8 }}>{error}</div>}
    </div></div>
  );
}
