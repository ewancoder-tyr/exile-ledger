#!/usr/bin/env bash
# One-time (and safe to re-run) server setup for exile-ledger on tyrmain. Run as root:
#
#   sudo bash setup-server.sh
#
# Prepares everything tyr-deploy.sh needs to deploy this project from a `v*` tag (see docs/deploy.md):
#   - /data/tyr/prod/exile-ledger/{postgres,raw,filters,snapshots} with the remapped container owners
#   - the repo cloned over HTTPS into /data/tyr/prod/exile-ledger/repo (a token is asked for if it is private)
#   - secrets.env (root, 600) with a generated database password
#   - the Caddy site block for exile.typingrealm.org, then a Caddy reload
#   - checks for what it cannot do itself: the typingrealm network, tyr-deploy, ghcr login, DNS
#
# Nothing that exists is overwritten: an existing secrets.env, clone or Caddy block is left as it is.
set -euo pipefail

PROJECT=exile-ledger
REPO_URL=${REPO_URL:-https://github.com/ewancoder-tyr/exile-ledger.git}
DOMAIN=exile.typingrealm.org
D=/data/tyr/prod/$PROJECT
CADDYFILE=/data/caddy/config/Caddyfile
TYR_DEPLOY=/data/projects/tyr-infra/tyr-deploy.sh

die()  { echo "error: $*" >&2; exit 1; }
ok()   { echo "  ok    $*"; }
warn() { echo "  WARN  $*"; WARNINGS+=("$*"); }
WARNINGS=()

[[ $EUID -eq 0 ]] || die "run as root (sudo bash $0)"
command -v docker >/dev/null || die "docker is not installed"
command -v git >/dev/null    || die "git is not installed"

# Docker's user-namespace offset, as tyr-infra/setup.sh computes it: container uid N is OFF+N on the host.
OFF=$(awk -F: '$1=="dockremap"{print $2; exit}' /etc/subuid 2>/dev/null || true)
OFF=${OFF:-0}
APP_UID=$((OFF + 1654))   # the .NET image's non-root user (compose.yml: user 1654:1654)
PG_UID=$((OFF + 999))     # postgres:16's postgres user
echo "== Folders (uid offset $OFF: app $APP_UID, postgres $PG_UID)"

install -d -m 0700 -o root -g root /data
install -d -m 0755 -o root -g root /data/tyr /data/tyr/prod
install -d -m 0700 -o root -g root "$D"
for f in raw filters snapshots; do
    install -d -m 0700 -o "$APP_UID" -g "$APP_UID" "$D/$f"
done
# Postgres insists on 0700 for its data directory.
install -d -m 0700 -o "$PG_UID" -g "$PG_UID" "$D/postgres"
ok "$D/{raw,filters,snapshots} -> $APP_UID, postgres -> $PG_UID"

echo "== Repository"
if [[ -d $D/repo/.git ]]; then
    ok "already cloned: $(git -C "$D/repo" remote get-url origin)"
else
    if GIT_TERMINAL_PROMPT=0 git ls-remote -q "$REPO_URL" HEAD >/dev/null 2>&1; then
        git clone -q "$REPO_URL" "$D/repo"
        ok "cloned $REPO_URL (public)"
    else
        echo "  $REPO_URL is private or does not exist yet."
        echo "  Paste a fine-grained GitHub token with read-only Contents access to this repo"
        echo "  (empty to skip; push the repo and re-run this script later):"
        read -rs -p "  token: " TOKEN; echo
        if [[ -n $TOKEN ]]; then
            # Stored only in a root-only file used by this clone, so tyr-deploy.sh's `git fetch` keeps working.
            CRED=$D/.git-credentials
            host=${REPO_URL#https://}; host=${host%%/*}
            umask 077
            printf 'https://x-access-token:%s@%s\n' "$TOKEN" "$host" > "$CRED"
            git -c credential.helper="store --file=$CRED" clone -q "$REPO_URL" "$D/repo" \
                || { rm -f "$CRED"; die "clone failed: check the token and that the repo exists"; }
            git -C "$D/repo" config credential.helper "store --file=$CRED"
            ok "cloned $REPO_URL (token in $CRED, mode 600)"
        else
            warn "repo not cloned: push it to $REPO_URL and re-run this script"
        fi
    fi
fi
[[ -d $D/repo ]] && chown -R root:root "$D/repo"

echo "== Secrets"
SECRETS=$D/secrets.env
if [[ -f $SECRETS ]]; then
    ok "$SECRETS exists, left as it is"
else
    read -r  -p "  LEDGER_CONTACT_EMAIL (User-Agent contact for GGG/poe.ninja): " EMAIL
    read -rs -p "  LEDGER_TELEGRAM_TOKEN (empty: no bot): " TG; echo
    PW=$(openssl rand -hex 24 2>/dev/null || head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
    umask 077
    cat > "$SECRETS" <<EOF
LEDGER_CONTACT_EMAIL=$EMAIL
LEDGER_TELEGRAM_TOKEN=$TG
POSTGRES_PASSWORD=$PW
ConnectionStrings__Ledger=Host=exile-ledger-db;Port=5432;Database=ledger;Username=ledger;Password=$PW
EOF
    ok "wrote $SECRETS (generated database password)"
    [[ -n $EMAIL ]] || warn "LEDGER_CONTACT_EMAIL is empty: the app makes no external requests until it is set in $SECRETS"
fi
chown root:root "$SECRETS"; chmod 600 "$SECRETS"

echo "== Caddy"
if [[ ! -f $CADDYFILE ]]; then
    warn "$CADDYFILE not found: add the $DOMAIN block by hand (docs/deploy.md step 3)"
elif grep -q "^[[:space:]]*$DOMAIN" "$CADDYFILE"; then
    ok "$DOMAIN already in $CADDYFILE"
else
    cp -p "$CADDYFILE" "$CADDYFILE.bak.$(date +%Y%m%d%H%M%S)"
    cat >> "$CADDYFILE" <<EOF

$DOMAIN {
    reverse_proxy $PROJECT:8080
}
EOF
    ok "added $DOMAIN to $CADDYFILE (backup next to it)"
    caddy=$(docker ps -q -f label=com.docker.swarm.service.name=tyr-infra_caddy | head -n1)
    [[ -n $caddy ]] || caddy=$(docker ps -q -f ancestor=caddy | head -n1)
    if [[ -z $caddy ]]; then
        warn "no running Caddy container found: reload Caddy yourself"
    elif docker exec "$caddy" caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
        ok "Caddy reloaded (until the app runs, $DOMAIN answers 502)"
    else
        warn "Caddy reload failed: check with docker exec $caddy caddy validate --config /etc/caddy/Caddyfile"
    fi
fi

echo "== Checks"
docker network inspect typingrealm >/dev/null 2>&1 \
    && ok "network typingrealm exists" \
    || warn "network typingrealm is missing: run tyr-infra/setup.sh prod"
[[ -x $TYR_DEPLOY ]] && ok "$TYR_DEPLOY present" || warn "$TYR_DEPLOY missing (tyr-ops tyrmain.md)"
id tyr-deploy >/dev/null 2>&1 && ok "user tyr-deploy exists" || warn "user tyr-deploy missing (tyr-ops tyrmain.md)"
[[ -f /etc/sudoers.d/tyr-deploy ]] && ok "sudoers rule for tyr-deploy present" || warn "/etc/sudoers.d/tyr-deploy missing"
grep -qs '"ghcr.io"' /root/.docker/config.json \
    && ok "docker is logged in to ghcr.io" \
    || warn "docker is not logged in to ghcr.io: the image will be private (docker login ghcr.io)"
if getent hosts "$DOMAIN" >/dev/null; then ok "$DOMAIN resolves to $(getent hosts "$DOMAIN" | awk '{print $1; exit}')"
else warn "$DOMAIN does not resolve yet: add the DNS record"; fi

echo
if ((${#WARNINGS[@]})); then
    echo "Done, with ${#WARNINGS[@]} thing(s) to fix:"; printf '  - %s\n' "${WARNINGS[@]}"
else
    echo "Done. Server side is ready."
fi
cat <<EOF

Next:
  1. Move the PC's data first (the server must not start from an empty database):
       on the PC:   deploy/copy-data-to-server.sh tyrmain
       here:        sudo sh ~/exile-ledger-import/import-data.sh ~/exile-ledger-import
  2. Stop the workers on the PC (one Telegram bot per token, no double fetching from GGG).
  3. Tag and push from the PC:  git tag v1 && git push origin v1
  4. Watch it start:  docker logs -f $PROJECT
EOF
