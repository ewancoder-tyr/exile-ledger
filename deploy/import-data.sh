#!/bin/sh
# Server side of deploy/copy-data-to-server.sh: puts the copied data in place and restores the database.
# Run on tyrmain as root:  sudo sh ~/exile-ledger-import/import-data.sh ~/exile-ledger-import
#
# The app container is stopped while the database is restored (it would otherwise write into a half-restored
# database); deploy or `docker compose up -d` afterwards starts it again. Existing tables are replaced.
set -eu
stage=${1:?usage: import-data.sh <staging dir>}
d=/data/tyr/prod/exile-ledger
project=tyr-prod-exile-ledger
[ -f "$stage/ledger.dump" ] || { echo "no $stage/ledger.dump"; exit 1; }

mkdir -p "$d/raw" "$d/filters" "$d/snapshots" "$d/postgres"
for f in raw filters snapshots; do rsync -a "$stage/$f/" "$d/$f/"; done
# The server remaps user ids: the app's uid 1654 is 101654 on the host, postgres' 999 is 100999.
chown -R 101654:101654 "$d/raw" "$d/filters" "$d/snapshots"
chown 100999:100999 "$d/postgres"

cd "$d/repo"
# compose.yml needs TAG; only the database is started here, so any value does.
export TAG="${TAG:-unused}"
docker compose -p "$project" stop exile-ledger 2>/dev/null || true
docker compose -p "$project" up -d exile-ledger-db
echo "Waiting for the database..."
until docker exec exile-ledger-db pg_isready -U ledger -d ledger >/dev/null 2>&1; do sleep 2; done
echo "Restoring (takes a while: indexes are rebuilt)..."
if ! docker exec -i exile-ledger-db pg_restore -U ledger -d ledger --clean --if-exists --no-owner < "$stage/ledger.dump"; then
  echo "pg_restore reported errors (above). Check them before starting the app."
  exit 1
fi
docker exec exile-ledger-db psql -U ledger -d ledger -tAc "SELECT 'exchange hours: ' || count(*) FROM raw_hour"
echo
echo "Done. Start the app by deploying (git tag) or: cd $d/repo && TAG=<image tag> docker compose -p $project up -d"
echo "Then remove $stage."
