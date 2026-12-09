import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'cut_session';
export const SESSION_DAYS = 30;

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Vergleicht das Passwort in konstanter Zeit. */
export function checkPassword(given: string, expected: string): boolean {
  if (!expected) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

const sign = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('base64url');

export function createSession(secret: string, now = Date.now()): string {
  const exp = String(now + SESSION_DAYS * 86_400_000);
  return `${exp}.${sign(secret, exp)}`;
}

export function verifySession(secret: string, value: string | undefined, now = Date.now()): boolean {
  if (!value) return false;
  const [exp, sig] = value.split('.');
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  const good = Buffer.from(sign(secret, exp));
  const got = Buffer.from(sig);
  if (good.length !== got.length || !timingSafeEqual(good, got)) return false;
  return Number(exp) > now;
}

/** Prüft den geheimen Schlüssel, den ein vorgeschalteter Login-Proxy (z. B. Caddy mit forward_auth) mitschickt. */
export function checkProxySecret(given: string | undefined, expected: string | undefined): boolean {
  if (!expected || !given) return false;
  return timingSafeEqual(digest(given), digest(expected));
}
