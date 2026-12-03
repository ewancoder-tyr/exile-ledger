#!/bin/sh
# Copies everything the app has gathered from this PC to the server, so the server does not gather it again.
# Run on the PC from anywhere; the app and database keep running (the dump is a consistent snapshot).
#
#   deploy/copy-data-to-server.sh <ssh-host> [staging dir on the server]
#
# Then, on the server as root:  sudo sh ~/exile-ledger-import/import-data.sh ~/exile-ledger-import
#
# The staging dir is relative to the SSH user's home by default: the server's /tmp is a small RAM disk.
#
# What moves: data/raw (raw CX and poe2scout responses, the only copy GGG may not serve again), data/filters,
# data/snapshots, and the database as a compressed dump (the 14 GB of tables pack to a few GB). rsync only sends
# what changed, so running it again later is quick for the files; the dump is sent whole each time.
set -eu
cd "$(dirname "$0")/.."
host=${1:?usage: deploy/copy-data-to-server.sh <ssh-host> [staging dir]}
stage=${2:-exile-ledger-import}

mkdir -p data/export data/snapshots data/filters
echo "Dumping the database (consistent snapshot, the app keeps running)..."
docker compose -f deploy/compose.yml exec -T db pg_dump -U ledger -d ledger -Fc -Z 6 > data/export/ledger.dump.tmp
mv data/export/ledger.dump.tmp data/export/ledger.dump
ls -lh data/export/ledger.dump

echo "Copying to $host:$stage ..."
ssh "$host" "mkdir -p '$stage'"
rsync -a --info=progress2 data/raw data/filters data/snapshots data/export/ledger.dump deploy/import-data.sh "$host:$stage/"
echo
case $stage in /*) p=$stage ;; *) p="~/$stage" ;; esac
echo "Done. On $host:  sudo sh $p/import-data.sh $p   (then: rm -r $p)"
