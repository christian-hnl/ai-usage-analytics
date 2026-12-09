#!/bin/sh
# AI Usage Analytics selbst hosten – ein Befehl auf einem Server mit Docker:
#   curl -fsSL https://raw.githubusercontent.com/christian-hnl/ai-usage-analytics/main/deploy/install.sh | sh
# Ohne Rückfragen: DOMAIN=tracker.example.com sh install.sh
# KI-Review über dein Claude-Abo einschalten (auch später, erneut ausführen): REVIEW=1 sh install.sh
set -eu
REPO=https://raw.githubusercontent.com/christian-hnl/ai-usage-analytics/main/deploy
DIR=${TRACKER_DIR:-$HOME/ai-usage-analytics}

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

chmod 600 .env

# Optional: KI-Review über Claude Code auf diesem Server, mit DEINEM Claude-Abo (nur für dich, nicht für andere).
# Das Token erzeugst du auf deinem Rechner mit `claude setup-token`; es steht danach nur in .env (Rechte 600).
if [ -z "${REVIEW:-}" ] && [ -r /dev/tty ]; then
  if ! grep -q '^REVIEW_VIA_CLAUDE=1' .env; then
    printf 'KI-Review über dein Claude-Abo auf diesem Server einschalten? [j/N] '
    read -r ANTWORT </dev/tty || ANTWORT=n
    case "$ANTWORT" in j|J|y|Y|ja|Ja) REVIEW=1 ;; *) REVIEW=0 ;; esac
  fi
fi
if [ "${REVIEW:-0}" = 1 ]; then
  if [ -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
    echo "Auf deinem eigenen Rechner ausführen: claude setup-token"
    printf 'Dann das Token hier einfügen (Eingabe bleibt unsichtbar): '
    stty -echo </dev/tty 2>/dev/null || true
    read -r CLAUDE_CODE_OAUTH_TOKEN </dev/tty
    stty echo </dev/tty 2>/dev/null || true
    echo
  fi
  case "$CLAUDE_CODE_OAUTH_TOKEN" in sk-ant-*) ;; *) echo "Das sieht nicht wie ein Claude-Token aus (sk-ant-…). KI-Review bleibt aus."; CLAUDE_CODE_OAUTH_TOKEN="" ;; esac
  if [ -n "$CLAUDE_CODE_OAUTH_TOKEN" ]; then
    grep -v -e '^REVIEW_VIA_CLAUDE=' -e '^CLAUDE_CODE_OAUTH_TOKEN=' .env > .env.neu || true
    printf 'REVIEW_VIA_CLAUDE=1\nCLAUDE_CODE_OAUTH_TOKEN=%s\n' "$CLAUDE_CODE_OAUTH_TOKEN" >> .env.neu
    chmod 600 .env.neu && mv .env.neu .env
  fi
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
if grep -q '^REVIEW_VIA_CLAUDE=1' .env; then echo "KI-Review: an. In der App unter Einstellungen → Analyse → KI-Review „Eigener Server“ wählen."; fi
if [ "$AUTO" = 1 ]; then echo "Updates: automatisch jede Nacht um 4:17 ($DIR/update.sh)."; else echo "Update: $DIR/update.sh"; fi
