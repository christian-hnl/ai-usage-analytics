# Mitmachen

Danke, dass du helfen willst. So läuft es:

1. **Issue zuerst** bei größeren Änderungen, damit wir die Richtung abstimmen.
2. **Fork, Branch, Pull Request** gegen `main`. Direkt auf `main` pusht niemand; jeder PR braucht grüne Tests und eine Freigabe des Maintainers.
3. **Lokal prüfen:** `npm ci`, `npm run typecheck`, `npm test`, `npm run build`.
4. **Stil:** TypeScript, Oberfläche auf Deutsch, schlicht. Reine Logik gehört nach `src/core/` und bekommt Tests in `test/`.
5. **Keine Secrets, keine echten Nutzungsdaten** in Commits, Screenshots oder Issues. Für Screenshots die Demo-Daten nutzen (`npx vite --config vite.config.mts`).
6. **Datenschutz:** Neue Netzwerkzugriffe gehören in die README unter „Datenschutz“ und brauchen einen guten Grund. Logins oder Tokens anderer Programme liest die App nicht.

Sicherheitslücken bitte privat melden, siehe [SECURITY.md](SECURITY.md).
