import { latestRate, type FxTable } from './fx';
import type { MoneyOptions } from './aggregate';
import type { AppState, Settings } from './types';

/** Gemeinsame Ableitung für Desktop, Web und Vorschau. */
export function moneyState(settings: Settings, fx: FxTable | null): Pick<AppState, 'money' | 'moneyNow' | 'fxInfo'> & { opts: MoneyOptions } {
  const days = fx ? Object.keys(fx).sort() : [];
  const last = days[days.length - 1];
  const fxInfo =
    settings.currency === 'USD'
      ? null
      : last
        ? `EZB-Tageskurs zum Zeitpunkt der Nutzung · aktuell 1 $ = ${fx![last]!.toLocaleString('de-DE', { maximumFractionDigits: 4 })} € (${new Date(`${last}T12:00:00Z`).toLocaleDateString('de-DE')})`
        : `Noch keine Tageskurse geladen, vorerst fester Kurs 1 $ = ${settings.eurRate.toLocaleString('de-DE')} €`;
  return {
    money: { currency: settings.currency, eurRate: 1 },
    moneyNow: { currency: settings.currency, eurRate: settings.currency === 'EUR' ? latestRate(fx, settings.eurRate) : 1 },
    fxInfo,
    opts: { currency: settings.currency, fx, fallbackRate: settings.eurRate },
  };
}
