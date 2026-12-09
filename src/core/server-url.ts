/** Macht aus Eingaben wie "ai.example.com/", " https://ai.example.com/web " eine saubere Server-Adresse (nur Origin). */
export function normalizeServerUrl(input: string): string {
  let v = input.trim();
  if (!v) throw new Error('Bitte eine Server-Adresse eintragen.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `https://${v}`;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new Error('Das ist keine gültige Adresse.');
  }
  if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') throw new Error('Bitte eine https-Adresse verwenden.');
  return u.origin;
}
