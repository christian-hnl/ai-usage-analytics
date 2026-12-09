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

echo
echo "Fertig: https://$DOMAIN (Zertifikat kommt in den ersten Minuten automatisch)."
if [ "$NEW" = 1 ]; then
  echo "Passwort fürs Web (steht auch in $DIR/.env): $PW"
fi
echo "In der Desktop-App: Einstellungen → Synchronisieren → https://$DOMAIN → Im Browser verbinden."
echo "Update später: cd $DIR && docker compose pull && docker compose up -d"
