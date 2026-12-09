#!/bin/sh
# Claude Usage Tracker selbst hosten – ein Befehl auf einem Server mit Docker:
#   curl -fsSL https://raw.githubusercontent.com/christian-hnl/claude-usage-tracker/main/deploy/install.sh | sh
# Ohne Rückfragen: DOMAIN=tracker.example.com sh install.sh
set -eu
REPO=https://raw.githubusercontent.com/christian-hnl/claude-usage-tracker/main/deploy
DIR=${TRACKER_DIR:-$HOME/claude-usage-tracker}

command -v docker >/dev/null 2>&1 || { echo "Docker fehlt. Installation: https://docs.docker.com/engine/install/"; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose (Plugin) fehlt."; exit 1; }

if [ -z "${DOMAIN:-}" ]; then
  printf 'Domain für den Tracker (DNS muss auf diesen Server zeigen), z. B. tracker.example.com: '
  read -r DOMAIN </dev/tty
fi
[ -n "$DOMAIN" ] || { echo "Keine Domain angegeben."; exit 1; }

mkdir -p "$DIR" && cd "$DIR"
curl -fsSL "$REPO/docker-compose.yml" -o docker-compose.yml
curl -fsSL "$REPO/Caddyfile" -o Caddyfile

if [ ! -f .env ]; then
  PW=$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')
  umask 077
  printf 'APP_PASSWORD=%s\nDOMAIN=%s\n' "$PW" "$DOMAIN" > .env
  NEW=1
else
  sed -i.bak "s|^DOMAIN=.*|DOMAIN=$DOMAIN|" .env && rm -f .env.bak
  NEW=0
fi

docker compose pull
docker compose up -d

# Automatisch aktuell bleiben: jede Nacht neues Image holen (abschalten mit AUTO_UPDATE=0)
cat > update.sh <<UPD
#!/bin/sh
cd "$DIR" && docker compose pull -q && docker compose up -d --remove-orphans && docker image prune -f >/dev/null
UPD
chmod +x update.sh
if [ "${AUTO_UPDATE:-1}" = 1 ] && command -v crontab >/dev/null 2>&1; then
  ( crontab -l 2>/dev/null | grep -v "$DIR/update.sh" || true; echo "17 4 * * * $DIR/update.sh >/dev/null 2>&1" ) | crontab -
  AUTO=1
else
  AUTO=0
fi

echo
echo "Fertig: https://$DOMAIN (Zertifikat kommt in den ersten Minuten automatisch)."
if [ "$NEW" = 1 ]; then
  echo "Passwort fürs Web (steht auch in $DIR/.env): $PW"
fi
echo "In der Desktop-App: Einstellungen → Synchronisieren → https://$DOMAIN → Im Browser verbinden."
if [ "$AUTO" = 1 ]; then echo "Updates: automatisch jede Nacht um 4:17 ($DIR/update.sh)."; else echo "Update: $DIR/update.sh"; fi
