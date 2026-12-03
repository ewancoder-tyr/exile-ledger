# Deploying to tyrmain (exile.typingrealm.org)

Same pattern as the other TyR apps (tyr-ops `tyrmain.md`, `deploy.md`): GitHub Actions builds the image, pushes it
to `ghcr.io/ewancoder-tyr/exile-ledger:sha-main-<commit>`, and on a semver tag (`v1`, `v1.2.0`; not `v1-beta`)
connects as `tyr-deploy`, whose forced command runs `tyr-deploy.sh exile-ledger prod <commit>`. That script checks the
commit is on `main`, checks it out in `/data/tyr/prod/exile-ledger/repo` and runs the root `compose.yml`.

Pushing to `main` builds and checks only; tagging deploys:

```sh
git tag v1 && git push origin v1
```

## One-time server setup

`deploy/setup-server.sh` does steps 1–3 and checks the rest (copy it to tyrmain, `sudo bash setup-server.sh`; safe to
re-run, overwrites nothing). It asks for a read-only GitHub token if the repo is private, and for the contact email
and Telegram token. The manual steps, for reference, all as root on tyrmain:

1. Folders (the server remaps user ids: container uid 1654 → 101654, postgres 999 → 100999):

   ```sh
   d=/data/tyr/prod/exile-ledger
   mkdir -p $d/raw $d/filters $d/snapshots $d/postgres
   chown 101654:101654 $d/raw $d/filters $d/snapshots
   chown 100999:100999 $d/postgres
   git clone https://github.com/ewancoder-tyr/exile-ledger.git $d/repo
   ```

2. Secrets, `/data/tyr/prod/exile-ledger/secrets.env`, mode 600, root-owned:

   ```sh
   LEDGER_CONTACT_EMAIL=...            # sent as the User-Agent contact to GGG and poe.ninja only
   LEDGER_TELEGRAM_TOKEN=...           # the bot (@ew_poe2bot)
   POSTGRES_PASSWORD=<random>
   ConnectionStrings__Ledger=Host=exile-ledger-db;Port=5432;Database=ledger;Username=ledger;Password=<same random>
   ```

3. Caddy (`/data/caddy/config/Caddyfile`), then reload Caddy:

   ```
   exile.typingrealm.org {
       reverse_proxy exile-ledger:8080
   }
   ```

4. DNS: `exile.typingrealm.org` → tyrmain.

5. Google: in Google Cloud Console, add `https://exile.typingrealm.org` to the authorised JavaScript origins of the
   OverLab OAuth client (the id is in `compose.yml`). Add `http://localhost:8080` too for local testing.

6. GitHub: the repo needs the `SSH_HOST`, `SSH_PORT`, `SSH_KEY`, `SSH_KEY_PASSPHRASE` and `SSH_FINGERPRINT` secrets
   (organisation secrets if OverLab uses those, otherwise repository secrets with the same values), and the ghcr
   package must be pullable by the server (`docker login ghcr.io` there, as for OverLab).

## Where the data lives

Everything the app keeps is in one folder, with the same layout on the PC and the server:

| | PC (`deploy/compose.yml`) | Server (`compose.yml`) |
|---|---|---|
| Database (about 14 GB, mostly the exchange history unpacked into tables) | `data/postgres` | `/data/tyr/prod/exile-ledger/postgres` |
| Raw CX and poe2scout responses (the only copy GGG may not serve again: back it up) | `data/raw` | `…/raw` |
| Loot filters | `data/filters` | `…/filters` |
| Frozen snapshots (`ledger snapshot`) | `data/snapshots` | `…/snapshots` |

Until 2026-12-04 the PC's database was the Docker volume `exile-ledger_pgdata`; it was copied to `data/postgres`. Once
the app has run fine on the new folder, remove the old volume with `docker volume rm exile-ledger_pgdata` (frees
about 14.5 GB on the system disk).

## Moving the data from the PC

The server must not start from scratch: copy what the PC gathered, then the server only fetches what is new (every
source fills in from its newest stored point; see `data-sources.md` §3a). The app and database keep running on the PC.

```sh
# On the PC, from the repo root: dumps the database, rsyncs data/ and the import script to the server
deploy/copy-data-to-server.sh tyrmain

# On tyrmain (staged in your home: /tmp there is a small RAM disk): puts the files in place, fixes ownership,
# restores the database
sudo sh ~/exile-ledger-import/import-data.sh ~/exile-ledger-import
rm -r ~/exile-ledger-import
```

Then deploy (tag `v1`). The app migrates the schema on start. Running the copy again later (before go-live) is safe:
rsync sends only new files and the import replaces the tables.

## After the server is live

- **Stop the workers on the PC** (`Ledger__RunWorkers` off, or `docker compose -f deploy/compose.yml stop app`):
  two hosts would fetch every CX hour from GGG twice, and two Telegram bots on one token fight over updates
  (Telegram answers 409 to the second poller).
- The data entered before sign-in existed (profile, holdings) belongs to the local user (id 1). After signing in
  with Google you get a fresh profile with the defaults; re-enter the few settings.
- Back up `/data/tyr/prod/exile-ledger/raw` and a nightly `pg_dump` off the server.
