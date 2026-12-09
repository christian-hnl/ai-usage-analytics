#!/bin/bash
# Beispiel-Deployment für ein Projekt-System, das nach jedem neuen Stand im Checkout dieses Skript ausführt.
# Hinter einem vorhandenen Caddy mit zentralem Login. Für eine einfache Installation reicht deploy/ (siehe README).
# Serverspezifisches steht nur auf dem Server in $PROJEKT_DIR/deploy.env:
#   DOMAIN=tracker.example.com   PROXY_NETZ=<Docker-Netz des Caddy>   SITE=<Pfad der Caddy-Seite>   RELOAD=<Befehl zum Neuladen>
# Daten: $PROJEKT_DATEN/tracker.db (nur der Container schreibt). Geheimnisse: $PROJEKT_DIR/geheim (einmalig erzeugt).
set -euo pipefail
D=${PROJEKT_DIR:?PROJEKT_DIR fehlt}
[ -f "$D/deploy.env" ] || { echo "$D/deploy.env fehlt"; exit 1; }
set -a; . "$D/deploy.env"; set +a
: "${DOMAIN:?}" "${PROXY_NETZ:?}" "${SITE:?}" "${RELOAD:?}"
export PROJEKT_DIR=$D PROJEKT_DATEN=${PROJEKT_DATEN:-$D/daten} PROXY_NETZ

# 1. Geheimnisse einmalig erzeugen (internes App-Passwort, Schlüssel zwischen Caddy und App)
mkdir -p "$D/geheim" && chmod 700 "$D/geheim"
if [ ! -s "$D/geheim/app.env" ]; then
	( umask 077
	  printf 'APP_PASSWORD=%s\nPROXY_AUTH_SECRET=%s\n' "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" \
		"$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" > "$D/geheim/app.env" )
	echo "Geheimnisse erzeugt"
fi
S=$(sed -n 's/^PROXY_AUTH_SECRET=//p' "$D/geheim/app.env")
( umask 077; printf 'header_up X-Proxy-Auth "%s"\n' "$S" > "$D/geheim/proxy.caddy.neu" )
if ! cmp -s "$D/geheim/proxy.caddy.neu" "$D/geheim/proxy.caddy"; then mv "$D/geheim/proxy.caddy.neu" "$D/geheim/proxy.caddy"; else rm -f "$D/geheim/proxy.caddy.neu"; fi

# 2. Erst bauen (inkl. Tests) – schlägt das fehl, läuft die alte Version weiter. Beim Zurückrollen keine Tests.
if [ -z "${PROJEKT_ROLLBACK:-}" ]; then
	docker run --rm -v "$PWD":/src:ro node:24-slim sh -c 'cp -r /src /app && cd /app && export ELECTRON_SKIP_BINARY_DOWNLOAD=1 && npm ci --ignore-scripts --silent && npx vitest run --config vitest.config.mts' \
		|| { echo "Tests fehlgeschlagen – nichts geändert"; exit 1; }
fi
GIT_COMMIT=$(git rev-parse --short HEAD 2>/dev/null || true) docker compose -f .projekt/compose.yml build --quiet
docker compose -f .projekt/compose.yml up -d --remove-orphans

# 3. Caddy-Seite nur bei Änderung – Caddy prüft sie, bei Fehler gilt wieder die alte
site="$SITE"
neu=$(mktemp); trap 'rm -f "$neu"' EXIT
sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__DIR__|$D|g" .projekt/site.caddy.vorlage > "$neu"
if ! cmp -s "$neu" "$site"; then
	cp "$site" "$site.alt" 2>/dev/null || true
	cp "$neu" "$site"
	if ! sh -c "$RELOAD"; then
		if [ -f "$site.alt" ]; then mv "$site.alt" "$site"; else rm -f "$site"; fi
		sh -c "$RELOAD" || true
		echo "Caddy-Seite abgelehnt – alte bleibt"; exit 1
	fi
	rm -f "$site.alt"
fi
echo "AI Usage Analytics aktualisiert: $(git rev-parse --short HEAD 2>/dev/null || echo ?)"
