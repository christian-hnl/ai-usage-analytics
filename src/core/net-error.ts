/**
 * Übersetzt Netzwerkfehler (Node: "fetch failed" mit cause, Chromium: "net::ERR_…") in verständliche Hinweise.
 * host: der angefragte Server, damit die Meldung sagt, wen die App nicht erreicht.
 */
export function explainNetError(err: unknown, host: string): string {
  if (!(err instanceof Error)) return `Server ${host} nicht erreichbar.`;
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return `${host} antwortet nicht (Zeitüberschreitung).`;
  const cause = (err as Error & { cause?: { code?: string; message?: string } }).cause;
  const raw = `${err.message} ${cause?.code ?? ''} ${cause?.message ?? ''}`;
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN/.test(raw)) return `Adresse ${host} nicht gefunden. Ist sie richtig geschrieben? Bei einer neuen Adresse kann es ein paar Minuten dauern, bis sie überall bekannt ist.`;
  if (/CERT|certificate|SSL|TLS|self.signed|UNABLE_TO_VERIFY|issuer/i.test(raw)) return `Das HTTPS-Zertifikat von ${host} wird nicht akzeptiert. Prüfe, ob ein Virenscanner oder Firmen-Proxy HTTPS mitliest.`;
  if (/ERR_CONNECTION_REFUSED|ECONNREFUSED/.test(raw)) return `${host} lehnt die Verbindung ab. Läuft der Server?`;
  if (/ERR_CONNECTION_TIMED_OUT|ETIMEDOUT|ERR_TIMED_OUT/.test(raw)) return `${host} antwortet nicht (Zeitüberschreitung).`;
  if (/ERR_INTERNET_DISCONNECTED|ENETUNREACH|ERR_NETWORK_CHANGED/.test(raw)) return 'Keine Internetverbindung.';
  if (/ERR_PROXY|ERR_TUNNEL/.test(raw)) return `Der Proxy lässt die Verbindung zu ${host} nicht durch.`;
  if (/fetch failed|net::ERR_|ECONNRESET|socket/i.test(raw)) return `Server ${host} nicht erreichbar (${cause?.code ?? err.message.replace(/^.*?(net::ERR_\w+).*$/, '$1')}).`;
  return err.message;
}
