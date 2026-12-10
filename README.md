<p align="center"><img src="docs/logo.svg" width="96" height="96" alt="Logo: drei ansteigende Münzstapel"></p>

<h1 align="center">AI Usage Analytics</h1>

Eine schlanke Menüleisten-App für **macOS** und **Windows**, die zeigt, wie viel du mit KI-Coding-Tools verbrauchst und wie effizient du dabei arbeitest. Mit Claude Code, Codex, Gemini CLI und Cursor sowie den API-Organisationen von Anthropic und OpenAI. Kein offizielles Produkt von Anthropic, OpenAI, Google oder Cursor.

- **Menüleiste / Infobereich:** Die heutigen Kosten stehen direkt neben dem Symbol (macOS). Ein Klick öffnet ein kompaktes Popover.
- **Popover:** Kosten von heute im Vergleich zu gestern, ein Verlauf über 14 Tage, das aktuelle **5-Stunden-Fenster** mit Tempo und Prognose sowie Effizienz-Score und wichtigster Tipp.
- **Dashboard:** Übersicht, Projekte, Sessions, API-Organisation und Einstellungen, dazu:
  - **Statistik** mit frei wählbarem Zeitraum (Heute, 7, 30, 90 Tage, dieses Jahr, **seit Beginn** oder eigener Zeitraum): Kosten nach Modell, Tokens nach Art, Arbeitszeiten als Heatmap, Modelle, Tools mit Fehlerquote, Sessionlängen, Prompts und Steuerung, jeweils mit Vergleich zum Vorzeitraum.
  - **Rückblick:** wie viele Prompts du geschrieben hast, wie lange du aktiv warst und wie lange die KI für dich gearbeitet hat (beides geschätzt aus Zeitabständen: Pausen über 5 Minuten zählen nicht), Sessions, Serien aktiver Tage, Rekorde, Lieblingsmodell und -uhrzeit, alles pro Anbieter (Claude, Codex, Gemini, Cursor, Cline-Familie, OpenCode, Chat-Webseiten) und im gewählten Zeitraum.
  - **Analyse**: 17 Prüfpunkte in sieben Bereichen (Kontext, Cache, Modellwahl, Prompts, Steuerung, Tools, Kostenverlauf), jeder mit Messwert, konkretem Verbesserungsvorschlag, geschätzter Ersparnis und Quelle. Jeder Punkt ist gekennzeichnet als *Empfehlung von Anthropic* oder *Faustregel dieser App*. Hintergrund in [docs/best-practices.md](docs/best-practices.md).
  - **KI-Review (optional):** Auf Knopfdruck bewertet Claude eine Stichprobe von bis zu 30 deiner Prompts und zeigt Vorher-Nachher-Beispiele. Wahlweise über Claude Code mit deinem Abo, über deinen eigenen Server oder mit einem API-Key (siehe [KI-Review](#ki-review)).
- **Datenquellen:**
  1. **Claude Code (lokal, automatisch):** liest die Transkripte unter `~/.claude/projects` und `~/.config/claude/projects` (bzw. `CLAUDE_CONFIG_DIR`). Dafür sind kein Konto und kein Key nötig, und es verlässt nichts deinen Rechner.
  2. **Codex und Gemini CLI (lokal, automatisch):** liest `~/.codex/sessions` (bzw. `CODEX_HOME`) und `~/.gemini/tmp`. Gezählt werden nur die Token-Angaben, keine Prompt-Texte. Kosten als API-Gegenwert nach den Listenpreisen von OpenAI bzw. Google.
  3. **Cline, Roo Code, Kilo Code und OpenCode (lokal, automatisch):** liest die Aufgaben dieser VS-Code-Erweiterungen (VS Code, Insiders, VSCodium, Cursor, Windsurf; `globalStorage/<Erweiterung>/tasks`) und OpenCodes Nachrichten (`~/.local/share/opencode`, Dateien und `opencode*.db`, nur lesend). Kosten so, wie die Tools sie selbst melden, bzw. nach Listenpreis.
  4. **Chat-Webseiten (optional):** claude.ai und ChatGPT über den offiziellen Datenexport, dazu live claude.ai, ChatGPT und Gemini über die Browser-Erweiterung. Tokens sind aus der Textlänge geschätzt.
  5. **Cursor-Team (optional):** echte berechnete Kosten über die [Admin-API](https://cursor.com/docs/account/teams/admin-api) (nur Team- und Business-Konten), stündlich, auf Wunsch nur für deine E-Mail.
  6. **OpenAI-Organisation (optional):** echte Kosten und Tokens über die Usage- und Costs-API mit einem Admin-Key. Erscheint wie die Anthropic-API unter API-Organisation, getrennt von Codex, damit nichts doppelt zählt.
  7. **Anthropic-API (optional):** echte Kosten und Tokens deiner Organisation über die [Usage and Cost Analytics API](https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api) mit einem Admin-API-Key. Der Key wird über den System-Schlüsselbund verschlüsselt (Keychain bzw. DPAPI).
- **Extras:** Tagesbudget mit Mitteilung, Euro oder Dollar, Start beim Anmelden, helles und dunkles Design.

Die Oberfläche ist auf Deutsch.

## Installieren

1. Unter [Releases](../../releases/latest) die passende Datei herunterladen: **`.dmg`** für macOS (Apple Silicon und Intel), **`.exe`** für Windows (x64 und ARM).
2. macOS: die App in den Programme-Ordner ziehen. Beim ersten Start blockiert macOS sie, weil sie nicht von Apple notarisiert ist: **Systemeinstellungen → Datenschutz & Sicherheit → Trotzdem öffnen** (oder im Terminal `xattr -cr "/Applications/AI Usage Analytics.app"`).
3. Windows: SmartScreen meldet „Unbekannter Herausgeber“: **Weitere Informationen → Trotzdem ausführen**.

**Updates:** Die App prüft alle 6 Stunden, ob es auf GitHub eine neue Version gibt (Einstellungen → App → Jetzt prüfen). Unter Windows lädt sie das Update im Hintergrund und installiert es nach „Neu starten“ oder beim nächsten Beenden. Unter macOS geht das ab Version 0.7.1 auch ohne Apple-Entwicklerkonto: Die App lädt das `-mac.zip` aus dem Release, prüft es gegen die SHA-256-Prüfsumme, die GitHub zu jeder Datei angibt, kontrolliert Bundle-ID, Version und Signatur und tauscht sich nach „Neu starten“ selbst aus. Voraussetzung: Die App liegt im Ordner „Programme“ und du hast dort Schreibrechte, sonst bleibt der Download-Link. Ältere Versionen einmal von Hand aktualisieren.

Die App braucht kein Konto: Sie liest die lokalen Claude-Code-Logs. API-Key, Abo-Limits und Sync sind optional und werden in den Einstellungen eingerichtet. Selbst bauen geht auch, siehe [Installer bauen](#installer-bauen).

## Konten, Abo-Limits und Kurse

- **Mehrere Claude-Konten:** Unter Einstellungen → Claude-Konten wählst du pro Konto frei, welche Quellen es nutzt: **Lokal** (Claude-Code-Logs, optional mit eigenem `CLAUDE_CONFIG_DIR`), **Abo** (5-Stunden- und Wochenlimits von Pro/Max) und **API** (Kosten der Organisation per Admin-Key). Oben rechts filterst du alle Ansichten auf ein Konto.
- **Abo-Limits:** Claude Code gibt die 5-Stunden- und Wochenlimits offiziell an seine [Statuszeile](https://code.claude.com/docs/en/statusline) weiter. Mit **Abo verbinden** trägt die App ein kleines Skript als Statuszeile in die `settings.json` von Claude Code ein (eine vorhandene Statuszeile wird weiter angezeigt, **Trennen** stellt sie wieder her). Das Skript legt nur die Limit-Werte in einer Datei ab, die App liest sie. Die App liest keinen Login und kein Token, denn Anthropic erlaubt Drittanbietern weder einen Claude-Login noch die Nutzung von Claude-Tokens ([Richtlinie](https://code.claude.com/docs/en/legal-and-compliance)). Die Werte aktualisieren sich nach jeder Antwort, solange Claude Code läuft.
- **Codex-Limits (ChatGPT-Plan):** Codex schreibt mit jeder Antwort den Stand deiner 5-Stunden- und Wochenlimits in seine Sitzungsdateien (`~/.codex/sessions`). Die App zeigt sie neben den Claude-Limits an, ohne Login und ohne Token.
- **claude.ai-Chats:** Chats im Browser oder in den Chat-Apps schreiben keine Protokolle auf deinen Rechner, und Anthropic nennt dafür keine Tokens. Die App bietet zwei Wege (Einstellungen → claude.ai-Chats), beide als eigenes Konto „claude.ai“ mit **geschätzten** Tokens (Textlänge ÷ 3,6, der bisherige Verlauf zählt wie Cache-Lesen):
  - **Datenexport (offiziell):** in claude.ai unter Einstellungen → Datenschutz → Daten exportieren, die ZIP aus der E-Mail importieren. Nicht live, aber vollständig und mit Datum.
  - **Browser-Erweiterung (live, auf eigenes Risiko):** `ai-usage-analytics-claude-ai-extension.zip` aus dem Release entpacken und im Browser als entpackte Erweiterung laden (Chrome/Edge: `chrome://extensions` → Entwicklermodus → Entpackte Erweiterung laden; Firefox: `about:debugging` → Temporäres Add-on). In der App „Koppeln“ klicken und den Code im Symbol der Erweiterung einfügen. Die Erweiterung liest nur mit, was in deinem Tab angezeigt wird, zählt nur Antworten, die dort live entstehen, stellt selbst keine Anfragen an claude.ai und schickt nur Zahlen an die App (nur `127.0.0.1:47613`, mit Kopplungs-Code). **Achtung:** Anthropics [Nutzungsbedingungen](https://www.anthropic.com/legal/consumer-terms) verbieten automatisierten Zugriff auf claude.ai. Ein Restrisiko für dein Konto bleibt.
  - Ein Login bei Anthropic oder OpenAI ist in Drittanbieter-Apps nicht erlaubt bzw. liefert keine Nutzungsdaten („Sign in with ChatGPT“ erlaubt nur das Verbrauchen des Kontingents). ChatGPT-Chats werden nicht gezählt.
- **Kurse zum Zeitpunkt der Nutzung:** In Euro rechnet jeder Eintrag mit dem EZB-Referenzkurs seines Tages ([frankfurter.dev](https://frankfurter.dev)), nicht mit dem heutigen. An Wochenenden und Feiertagen gilt der letzte Kurs davor. Modellpreise haben ein Gültigkeitsdatum (`PRICE_HISTORY` in `src/core/pricing.ts`), damit spätere Preisänderungen alte Kosten nicht verändern.

## KI-Review

Drei Wege, unter Einstellungen → Analyse → KI-Review wählbar. Auf allen dreien werden Schlüssel, Tokens, Passwörter und E-Mail-Adressen vorher geschwärzt, und es gehen höchstens 30 gekürzte Prompts hinaus, nur wenn du auf „Review starten“ klickst.

- **Claude Code (Standard):** Die App ruft das auf deinem Rechner installierte Claude Code auf (`claude -p`), angemeldet mit deinem Claude-Abo. Keine Extrakosten. Claude Code läuft dabei abgeschottet: leerer Ordner, keine Werkzeuge, keine MCP-Server, keine gespeicherte Sitzung. Die App liest keinen Login und kein Token, Claude Code meldet sich selbst an.
- **Eigener Server:** Dein Server führt dasselbe aus, praktisch für Rechner ohne Claude Code. Nur deine verbundenen Geräte dürfen es nutzen, höchstens 10 Reviews am Tag (`REVIEW_PER_DAY`), eines gleichzeitig. Prompts werden auf dem Server weder gespeichert noch geloggt.
- **API-Key:** Normaler API-Key aus der Claude Console, ein paar Cent pro Review.

**Server einrichten:** `REVIEW=1 sh install.sh` (oder einfach `install.sh` erneut ausführen und mit „j“ antworten). Das Skript fragt nach einem Token, das du auf deinem eigenen Rechner mit `claude setup-token` erzeugst, und legt es nur in `.env` (Rechte 600) ab. Von Hand: `REVIEW_VIA_CLAUDE=1` und `CLAUDE_CODE_OAUTH_TOKEN=…` in die `.env`. Danach in der App „Eigener Server“ wählen.

**Wichtig:** Anthropic erlaubt, das unveränderte Claude Code mit dem eigenen Abo zu nutzen, aber nicht, Anfragen anderer Leute über ein Abo zu leiten ([Richtlinie](https://code.claude.com/docs/en/legal-and-compliance)). Die Abo-Limits gelten für gewöhnliche, persönliche Nutzung. Schalte das Server-Review deshalb nur für dich selbst ein, nicht für einen Server, den andere mitbenutzen.

## Screenshots

| Popover | Dashboard |
| --- | --- |
| ![Popover](docs/screenshots/popover.png) | ![Übersicht](docs/screenshots/overview.png) |
| ![Popover dunkel](docs/screenshots/popover-dark.png) | ![Statistik](docs/screenshots/stats.png) |
| ![Eigener Zeitraum](docs/screenshots/range.png) | ![Analyse](docs/screenshots/analysis.png) |

## Was die Zahlen bedeuten

| Kennzahl | Bedeutung |
| --- | --- |
| **Kosten (lokal)** | *API-Gegenwert*: was die Tokens zu Anthropic-Listenpreisen kosten würden (Stand Nov. 2026, `src/core/pricing.ts`). Mit Pro oder Max zahlst du das nicht, siehst aber, wie viel Wert du aus dem Abo ziehst. |
| **5-Stunden-Fenster** | Pro und Max begrenzen die Nutzung in Fenstern von 5 Stunden. Die App bildet diese Fenster aus deinen Logs nach (Beginn = erste Anfrage, auf die volle Stunde abgerundet). Weil Anthropic die genauen Limits nicht veröffentlicht, vergleicht der Balken mit **deinem bisher teuersten Fenster**. |
| **Cache-Quote** | Anteil des Kontexts, der aus dem Prompt-Cache gelesen wurde (kostet etwa 10 % des normalen Inputs). |
| **Effizienz-Score** | Faustregel dieser App (keine offizielle Kennzahl): gewichteter Mittelwert der Bereiche Kontext 20 %, Cache 20 %, Modellwahl 15 %, Prompts 15 %, Steuerung 10 %, Tools 10 %, Kostenverlauf 10 %. Die Gewichte stehen in `src/core/analysis.ts`. |
| **Prompt-Merkmale** | Werden lokal mit einfachen Mustern erkannt (Dateiverweis, eingefügtes Material, Korrektur, Ziel/Kriterium, sehr kurzer Auftrag). Gespeichert werden nur diese Merkmale und die Länge, nicht der Text. Abschaltbar in den Einstellungen. |
| **API-Organisation** | Tatsächliche Kosten nach Rabatten und vor Guthaben, laut Anthropic. Die Daten kommen mit 4 bis 24 Stunden Verzögerung und sind nach UTC-Tagen gruppiert. Sie werden getrennt von den lokalen Daten gezeigt, damit nichts doppelt zählt. |

## Entwicklung

Voraussetzung: Node.js 22.

```bash
npm install
npm run dev        # Vite + Electron mit Hot Reload
npm test           # Unit-Tests (Parser, Preise, Auswertung, API-Abruf gegen einen Fake-Server)
npm run typecheck
```

Ohne Electron lässt sich die Oberfläche auch im Browser mit Demo-Daten ansehen: `npx vite --config vite.config.mts`, dann `http://localhost:5173/#popover` oder `#dashboard`.

### Aufbau

```
electron/        Hauptprozess: Tray, Fenster, IPC, Log-Scanner, Admin-API, Einstellungen
src/core/        Reine Logik ohne Electron: Parser, Preise, Aggregation, Effizienz, Formatierung
src/renderer/    React-Oberfläche (Popover + Dashboard), eigene SVG-Diagramme, kein UI-Framework
build/           App- und Tray-Icons, macOS-Entitlements
test/            Vitest
```

## Web-Version und Sync (eigener Server)

Die Desktop-Apps können ihre Daten auf deinen eigenen Server laden. Dort gibt es dieselben Seiten im Browser (z. B. unter `https://tracker.example.com`), mit Passwort geschützt, und jede Desktop-App zeigt auf Wunsch die Summe aller Geräte.

- **Was übertragen wird:** Tokens, Kosten, Modell, Projektname, Session-ID, Zeitpunkte, Tool-Namen und die Prompt-Merkmale (Länge, Dateiverweis, Korrektur …). **Keine Prompt-Texte.** Das letzte KI-Review wird mitgeschickt, damit es im Web sichtbar ist.
- **Anmeldung im Web:** ein Passwort (`APP_PASSWORD`, mindestens 12 Zeichen). Die Sitzung hält 30 Tage (HttpOnly-Cookie, nur über HTTPS). Nach 10 Fehlversuchen in 15 Minuten wird die IP gesperrt.
- **Geräte:** In der Desktop-App unter Einstellungen → Synchronisieren Server-Adresse eintragen und auf **Im Browser verbinden** klicken. Der Browser öffnet die Web-Version hinter deinem Login, du bestätigst das Gerät, und der Geräte-Code geht direkt an die App (über 127.0.0.1, nicht über das Netz). Alternativ erzeugst du im Web unter Einstellungen → Geräte einen Code von Hand. Codes lassen sich einzeln widerrufen. Auf dem Server liegt nur ein Hash.
- **Speicher:** SQLite-Datei im Docker-Volume `tracker-data`.

### Selbst hosten (ein Befehl)

Jeder kann seinen eigenen Sync-Server betreiben. Voraussetzung: ein Server mit Docker (z. B. ein kleiner VPS) und eine (Sub-)Domain, deren DNS-Eintrag (A bzw. AAAA) auf den Server zeigt. Die Ports 80 und 443 müssen frei sein.

```bash
curl -fsSL https://raw.githubusercontent.com/christian-hnl/ai-usage-analytics/main/deploy/install.sh | sh
```

Das Skript fragt nach der Domain, erzeugt ein zufälliges Web-Passwort, lädt das fertige Image (`ghcr.io/christian-hnl/ai-usage-analytics`, für amd64 und arm64) und startet Tracker und Caddy (HTTPS automatisch über Let's Encrypt). Danach in jeder Desktop-App: **Einstellungen → Synchronisieren → Adresse eintragen → Im Browser verbinden**.

- **Updates:** laufen automatisch jede Nacht (Cron, `update.sh` im Installationsordner). Abschalten mit `AUTO_UPDATE=0` beim Installieren, von Hand jederzeit `~/ai-usage-analytics/update.sh`.
- **Von Hand:** `deploy/docker-compose.yml`, `deploy/Caddyfile` und `deploy/.env.example` (als `.env`, ausgefüllt) in einen Ordner legen, dann `docker compose up -d`.
- **Schon ein Reverse-Proxy da** (nginx, Traefik, Caddy): den `caddy`-Dienst weglassen, beim `tracker` `ports: ["127.0.0.1:8080:8080"]` freigeben und die Domain dorthin leiten.
- **Selbst bauen statt Image:** im Repo `docker build -t ai-usage-analytics .`
- **Lokal testen ohne Docker:** `npm run serve:web` (Passwort `bitte-lokal-aendern`, http://localhost:8080).

**Nichts doppelt, nichts vergessen:** Jeder Eintrag hat eine stabile ID aus der Claude-Code-Antwort. Der Server speichert jede ID nur einmal, auch wenn zwei Geräte dieselben Logs haben (z. B. ein geteilter Claude-Ordner). Jedes Gerät merkt sich, welche IDs der Server bestätigt hat, und schickt alles andere, egal wie alt. So werden Offline-Phasen und später gefundene Logs vollständig nachgeholt. Lokale Daten und API-Kosten werden getrennt angezeigt und nie addiert.

### Hinter einem vorhandenen Login (Reverse-Proxy)

Steht vor der App schon eine zentrale Anmeldung (z. B. Authelia, Authentik oder Caddy `forward_auth`), kann die App ihr vertrauen und die eigene Passwortabfrage überspringen: Setze `PROXY_AUTH_SECRET` (zufällig, lang) und lass den Proxy bei angemeldeten Anfragen die Header `X-Proxy-Auth: <Secret>` und `Remote-User: <Name>` mitschicken. `/api/sync/*` und `/api/health` müssen ohne diesen Login erreichbar bleiben, dort melden sich die Desktop-Apps mit ihrem Geräte-Code an. Der Proxy muss beide Header bei eingehenden Anfragen entfernen. Ein Beispiel für so ein Setup (Caddy mit zentralem Login, automatisches Update bei jedem Push) liegt in `.projekt/`.

## Installer bauen

Lokal (jeweils auf dem passenden Betriebssystem):

```bash
npm run dist:mac   # release/*.dmg (Universal: Apple Silicon + Intel)
npm run dist:win   # release/*.exe (x64 + arm64)
```

Über GitHub Actions: Workflow **Release** manuell starten (Installer liegen als Artefakte am Lauf; mit Haken bei „release“ zusätzlich als GitHub-Release mit Tag `v<Version>`) oder einen Tag `v*` pushen.

### Signieren und Veröffentlichen

Ohne Apple-Zertifikat wird die Mac-App nur ad hoc signiert. Beim ersten Start blockiert macOS sie: Öffne dann **Systemeinstellungen → Datenschutz & Sicherheit** und klicke unten auf **Trotzdem öffnen** (alternativ im Terminal `xattr -cr "/Applications/AI Usage Analytics.app"`). Windows SmartScreen zeigt „Unbekannter Herausgeber“: **Weitere Informationen → Trotzdem ausführen**. Für die Eigennutzung ist das in Ordnung. Für eine Veröffentlichung trägst du diese Repository-Secrets ein, der Release-Workflow nutzt sie automatisch:

| Secret | Wofür |
| --- | --- |
| `MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD` | „Developer ID Application“-Zertifikat (Apple Developer Program, 99 $/Jahr), als .p12 base64-kodiert |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarisierung durch Apple |
| `WIN_CERT_PFX_BASE64`, `WIN_CERT_PASSWORD` | Code-Signing-Zertifikat für Windows (.pfx). Alternativ Azure Trusted Signing über `win.azureSignOptions` in `package.json`. |

Hardened Runtime und Entitlements für die Notarisierung sind schon eingerichtet (`build/entitlements.mac.plist`).

## Datenschutz

Die lokale Auswertung läuft vollständig auf deinem Rechner. Die App baut nur in diesen Fällen Verbindungen auf:

1. **Euro-Kurse:** Bei Anzeige in Euro holt sie die EZB-Tageskurse von `api.frankfurter.dev` (ohne Daten von dir).
2. **Admin-Key eingetragen:** Nutzungs- und Kostendaten deiner Organisation werden von `api.anthropic.com` abgerufen.
3. **KI-Review:** Nur wenn du auf „Review starten“ klickst, geht eine Stichprobe deiner Prompts an Claude: über Claude Code auf deinem Rechner, über deinen eigenen Server oder an `api.anthropic.com`. Vorher siehst du Anzahl, Kosten und auf Wunsch genau den Text. API-Schlüssel, Tokens, Passwörter und E-Mail-Adressen werden vorher geschwärzt. Gespeichert wird nur das Ergebnis.
4. **Sync:** Nur wenn du einen eigenen Server einträgst, gehen Nutzungsdaten (ohne Prompt-Texte) dorthin.
5. **Weitere Anbieter:** Mit Admin-Key holt die App Nutzungsdaten von `api.openai.com` bzw. `api.cursor.com`. Codex und Gemini CLI werden nur lokal gelesen.
6. **Updates:** Alle 6 Stunden fragt die App bei `api.github.com` bzw. `github.com` nach der neuesten Version (ohne Daten von dir) und lädt das Update von dort.
7. **claude.ai-Erweiterung:** Nur wenn du sie koppelst, nimmt die App auf `127.0.0.1:47613` Zeichenzahlen, Zeiten und Modellnamen von der Erweiterung an (nur mit Kopplungs-Code, Anfragen von Webseiten werden abgelehnt). Texte werden weder übertragen noch gespeichert, auch nicht beim Import des Exports.

Alle Keys werden über den System-Schlüsselbund verschlüsselt (Keychain bzw. DPAPI). Verweigert das System den Schlüsselbund (z. B. weil sich die ad-hoc-Signatur nach einem Update geändert hat), verschlüsselt die App mit AES-256-GCM und einem zufälligen Geräteschlüssel in ihrem Datenordner, den nur dein Benutzerkonto lesen darf. Es gibt keine Telemetrie.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Kein offizielles Produkt von Anthropic.
