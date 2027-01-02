# Deploy, rollback and backups

Operational runbook for prodbox (SPEC.md #12, issues #94, #95, #98). Read
`docker/deploy/compose.deploy.yml` and `scripts/deploy/lib.sh` alongside this
if a command here needs more context than a one-liner gives.

The planned move to Azure is described in `projects/canonry` of `letsrebase/infra`, a private repository; nothing of it is applied.

## Architecture in one paragraph

A release tag push (`app-vX.Y.Z` or `landing-vX.Y.Z`, see "Release tags" below) triggers
`.github/workflows/deploy.yml`. It refuses to
proceed unless the tagged commit has a completed, successful `CI` run, builds
the runtime image once on a GitHub-hosted runner and pushes it to GHCR, then
hands off to a self-hosted runner living on prodbox itself for the deploy
step. `scripts/deploy/release.sh` writes an immutable `releases/<sha>`
directory (a copy of `docker/deploy/compose.deploy.yml` pinned to that
build's image, plus a generated `.env`), flips the `current` symlink to it
atomically, runs `docker compose up -d` (which recreates only the `web`
container unless the release changes the Postgres service itself), and gates on `/healthz` actually serving the version and commit
that was built, not just answering 200. The gate also refuses a release whose
`/healthz` reports `mail: false`, meaning the container has no `RESEND_API_KEY`
and `MAIL_FROM` and therefore cannot send a password reset (#277); a release
built before `/healthz` reported that field at all serves no `mail` key and is
not refused, so a rollback to one still works. A failed gate flips `current` back
and recreates the container again automatically, the same operation a manual
rollback performs by hand. `DEPLOYED.json` at the stack's root always
reflects whatever is actually live. `scripts/deploy/prune-releases.sh` keeps
the 5 most recent releases (plus whatever `current` points at, even if
older).

Every release pulls its image by digest (~700 MB), so after a healthy release
`release.sh` also runs `scripts/deploy/prune-images.sh` (LOR-73). It removes the
`ghcr.io/fiorelorenzo/canonry-web` and `canonry-landing` images that no retained
release of any stack pins (the `.env` of every release dir under
`/opt/apps/{canonry,canonry-landing}/{prod,preview}`, plus each stack's
`DEPLOYED.json`) and that no container, running or stopped, was created from, so a
rollback inside the window never needs a pull. It never looks at another
repository's images (the host is shared; no `docker image prune -a`, no builder
prune), takes a `flock` on `/opt/apps/.prune-images.lock` so two prunes never
overlap (it does not serialise against a release in progress: an image already
local but not yet pinned by any release `.env`, for instance on a retry of the
same sha, could be removed while `compose up` runs, and the worst case is a
failed health gate and an automatic rollback), refuses to run if no release pins anything, and a failure
never fails the release. To see what it would do, run
`scripts/deploy/prune-images.sh --dry-run [--apps-root /opt/apps]`.

That paragraph is the product. The landing (`apps/landing`) is a second app on the same
scripts, with a `preview` and a `prod` stack of its own, described below; it used to ship
from the old `canonry-landing` repository and ships from here since LOR-1328.

Two independent stacks live on prodbox, `prod` and `preview`, each its own
directory under `/opt/apps/canonry/<stack>`, its own Postgres, its
own secrets file, never sharing a compose project. The one thing the two secrets
files hold in common on purpose is the provider credentials: `AI_GATEWAY_API_KEY` and
`ELEVENLABS_API_KEY` are the same value in both, one
account per provider, decided on issue #609 and written up in
`docker/deploy/secrets.env.example`.

`release.sh` and `rollback.sh` also refuse a release whose Postgres image is another major
than the one that initialised the stack's data volume, before anything is touched (LOR-1223,
"Moving a stack to a new Postgres major" below).

`release.sh` refuses to deploy a commit that is an ancestor of whatever is
already live for that stack (issue #228). `preview` hangs off `workflow_run`,
so during a GitHub incident an older commit's CI run can finish after a
newer commit's has already deployed, and nothing about that request looks
different from a normal deploy by the time it reaches `release.sh`. The
check is `git merge-base --is-ancestor` between the incoming sha and
`DEPLOYED.json`'s `commit` field, the value `release.sh` already reads
before touching anything, so there is no second source of truth for what is
live. A match logs one line naming both shas and exits 0 without touching
`current`, `DEPLOYED.json` or the containers, because a superseded deploy is
not a failure and should not page anyone. It never fires for a rollback:
`rollback.sh` deliberately moves to an older release and never calls
`release.sh`, it flips `current` and runs compose itself. Redeploying the
sha that is already live is not treated as superseded -- git considers a
commit its own ancestor, but the check excludes that case on purpose, so
whatever `release.sh` already did for that (refusing, because the release
directory is immutable once written) still happens, unchanged.

A live commit that no longer exists (the tip of a squash-merged
branch) is fetched from origin once. If the remote does not have it either and
the checkout is complete, the deploy goes ahead as a forward one. A fetch that
fails for any other reason, or a missing commit on a shallow checkout, is a
hard failure.

## Own text keys (`BYO_TEXT_KEYS`)

A GM can save provider keys at `/settings/keys`. A sound key goes straight to
ElevenLabs and is always used. A text key goes through Vercel AI Gateway,
which retries a failed own key on Canonry's account and reports afterwards whose key
served the call, so text keys are off unless a stack's `secrets.env` sets
`BYO_TEXT_KEYS=on`. Before setting it:

1. In Vercel, look for the team setting that turns off fallback to Vercel's keys for
   own-key requests, and turn it on if it is there.
2. Make one real call with a good key and confirm that
   `providerMetadata.gateway.routing` names `credentialType: "byok"` on the successful
   attempt, both for a whole answer and for a streamed one. Without it every own-key call
   is refused as unconfirmed. A bad key's report is recorded
   (`packages/ai/src/fixtures/gateway-bad-own-key.json`): the refused `byok` attempt, then a
   successful `system` one.
   Make the call on the model each text purpose is routed to, at its row's reasoning level
   (`premium` is `openai/gpt-6.1-terra` at `low`, LOR-2013): a key whose account cannot use that
   model is stopped on its first call, and the key test calls it with a 16-token cap.
3. Run one web process. The calls out on each account's keys are counted in memory.

While on, watch the logs for `own_key_unconfirmed`. Removing the variable and restarting
puts every call back on credits.

## Sounds made on our server (`LOCAL_SOUND`)

Off unless a stack's `shared/secrets.env` sets `LOCAL_SOUND=on` (LOR-2292). On, a place's sound
is made by the `sound` service with Stable Audio 3 Small SFX on the host's CPU instead of
ElevenLabs. Sounds made with AI. Powered by Stability AI.

Before turning it on:

- Register for the [Stability Community License](https://stability.ai/community-license); it is
  free under US$1M of yearly revenue. The weights' and the encoder's licence texts are in the
  worker image under `/sa3/licences`.
- One stack at a time on a host of 4 cores and 8 GB: a render holds about 2.2 GB, two at once
  leave little free.
- The first deploy with the setting on downloads 1.2 GB of weights into the `soundweights`
  volume (`sound-weights`, checked by hash) and the runner then writes about 0.6 GB of compiled
  caches beside them. Until it has them the worker restarts and a press says the sound was not
  made, charging nothing.

The worker reaches only Postgres (its network is internal), renders one job of `sound_job` at a
time, is held to 2 CPUs and 3 GB at the lowest CPU weight, and logs job ids, times and sizes,
never a prompt. Nothing depends on it, so the health gate and the app do not wait for it. The
first release that ships it recreates the Postgres container once, to put it on that network.

Measured on prodbox on 2 January 2027 under the same limits (2 CPUs, 3 GB, no swap), with
`app.canonry.io/healthz` at a median of 56 ms before:

| Render             | Time | Peak memory | healthz median |
| ------------------ | ---- | ----------- | -------------- |
| Small SFX, 30 s    | 13 s | 2.1 GB      | 65 ms          |
| Small SFX, 60 s    | 12 s | 2.1 GB      | 55 ms          |
| Medium, 30 s       | 38 s | 2.1 GB      | 59 ms          |
| Medium, 60 s       | 46 s | 2.2 GB      | 66 ms          |

The host kept at least 3.6 GB available. The weights directory has to be writable: without its
compiled cache the runner packs the weights in memory and was killed at 3 GB.

## Recorded sessions (LOR-1263)

Recording a played session is off on every stack. It runs only with both of these in the stack's
secrets, and neither is set until the price (`operation_price` rows `session.transcribe` and
`session.recap`, provisional) and the legal texts are decided:

- `SESSION_RECORDING=on`
- `RECORDINGS_ENCRYPTION_KEY`, 32 random bytes in base64 (`openssl rand -base64 32`). It wraps the
  key of each recording. Losing it loses only sound not yet written out, which lives at most seven
  days.

Sound is kept under `<MEDIA_ROOT>/.recordings`, encrypted, served by no route and in no backup:
the only backups are Postgres dumps. The transcript is in Postgres, so a dump taken before the GM
deletes one still holds it until that dump is pruned. Turning the feature off again stops the
worker and answers 404 on every route, while the sweep keeps deleting sound, with the key or
without it. One recording keeps at most 2 GiB of sound, one account 6 GiB and one world 4 GiB.
The image carries ffmpeg, which runs with a 2 GiB and 30 minute limit and none of the server's
variables.

## Selling plans (LOR-1974)

Plus and Pro are sold through Stripe Managed Payments: Stripe, as Link, is the merchant of
record. A stack sells only when its `secrets.env` sets `STRIPE_SECRET_KEY` and
`STRIPE_WEBHOOK_SECRET`. Set up a Stripe account (test mode for preview, live for prod) with:

```bash
STRIPE_SECRET_KEY=sk_... node scripts/stripe-setup.mjs \
  https://preview.canonry.io/settings/billing/webhook ~/canonry-stripe-webhook.secret
```

It creates or reconciles the two products and prices (by `lookup_key`), the customer portal
and that URL's webhook endpoint, and writes the signing secret, which Stripe shows only once,
to the file with mode 600. Running it again changes nothing that already matches.

Only the dashboard can do the rest: activate the account, turn Managed Payments on, set the
statement descriptor and the support address, choose the emails for failed payments and
expiring cards, and under Billing, Revenue recovery, Retries, set what happens to a
subscription when every retry fails to "cancel the subscription" (the app cancels an `unpaid`
one itself; one left `past_due` for ever stays on its paid plan's page). Link answers payment support and may refund if a question goes unanswered
for 48 hours.

### A withdrawal that did not come from the button (LOR-2224)

A buyer may withdraw by writing to support@canonry.io or to Link's support. Both have to be
written down here, or nothing stops the same account from buying again. Take the subscription's
id, its start and its customer from Stripe, and use the moment the message arrived. The account
has to be that customer's (`select user_id from user_billing where stripe_customer_id =
'cus_...'`): with another one the plan ends and nothing is given back.

```sql
insert into withdrawal (user_id, stripe_subscription_id, plan, bought_at, declared_at)
values ('<user id>', 'sub_...', 'plus', '<start>', '<message received>');
```

**This moves money.** Within ten minutes the sweep ends the subscription, gives back every
payment that is not refunded yet and sends the buyer the confirmation. To let an account buy
again before the 12 months, delete its row, only once `settled_at` and `receipt_sent_at` are
both set: before that the row is the only record of what is owed.

## One-time setup on prodbox

Everything below happens once per stack. Run as a user with docker access.

1. **Register the self-hosted runner** with the label `prodbox` (Settings ->
   Actions -> Runners -> New self-hosted runner, in this repository or its
   organization). `.github/workflows/deploy.yml`'s deploy job targets
   `runs-on: [self-hosted, prodbox]`; without a runner carrying that label the
   job queues forever.

2. **The deploy account already exists on this box**: `prod`, a member of
   the `docker` group with passwordless sudo. Every release, rollback and
   backup unit runs as `prod`, the same account this whole setup runs as --
   not a separate `canonry-deploy` service account, so there is only one
   account's permissions to reason about, not two that can drift apart.

3. **Create the stack directories** (repeat for `preview` with its own
   port block). `/opt/apps` is root-owned, so the top level needs `sudo`
   once; `backups/` is deliberately _not_ created here -- the first backup
   run (by hand or by the timer) creates it itself with `UMask=0077`
   (owner-only), so a plain `mkdir` here would leave it world-readable
   until that first run instead of before it:

   ```
   sudo mkdir -p /opt/apps/canonry && sudo chown prod:prod /opt/apps/canonry
   mkdir -p /opt/apps/canonry/prod/shared
   ```

4. **Write the shared secrets file** from the template committed at
   `docker/deploy/secrets.env.example`:

   ```
   cp docker/deploy/secrets.env.example /opt/apps/canonry/prod/shared/secrets.env
   chmod 600 /opt/apps/canonry/prod/shared/secrets.env
   # edit it: real POSTGRES_PASSWORD, DATABASE_URL, BETTER_AUTH_SECRET, social
   # provider credentials, STAFF_EMAILS, a real Vercel AI_GATEWAY_API_KEY (not a
   # leftover Cloudflare one - see the template's own comment), ElevenLabs
   # credentials, ORIGIN, and for preview a distinct port block
   # (WEB_PORT=5296 per docker/Caddyfile.example's convention).
   ```

   This file is never committed and never generated by any script; it is the
   one thing on prodbox that has to be created and kept correct by hand.

5. **Point Caddy** at the stack's `WEB_PORT` (`docker/Caddyfile.example` has
   both stacks' blocks).

6. **Install the backup units** (once, not per stack: `canonry-backup-postgres@.service`
   is a template parameterized by stack via systemd's `%i`, and the `OnFailure=`
   alert handler is one global unit):

   ```
   sudo cp docker/deploy/systemd/canonry-backup-*.service docker/deploy/systemd/canonry-backup-*.timer /etc/systemd/system/
   sudo cp scripts/deploy/backup-alert.sh /usr/local/bin/canonry-backup-alert.sh
   sudo chmod +x /usr/local/bin/canonry-backup-alert.sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now \
     canonry-backup-postgres@prod.timer canonry-backup-postgres@preview.timer
   ```

   The landing's drop-in and timer are not part of this setup: they point at a release
   that only exists after the first `landing-v*` deploy, so they are installed then, see
   "Cutting over the landing's prod" step 7.

   `landing` is a third Postgres instance for the landing's database (waitlist
   signups). It reuses the same template; the drop-in
   `canonry-backup-postgres@landing.service.d/landing.conf` (installed after the first
   `landing-v*` release) only repoints the
   container, the output directory (`/opt/apps/canonry-landing/prod/backups/`)
   and the script path, so retention, alert and healthchecks slug are identical.

   `backup-alert.sh` is deliberately self-contained (no shared `lib.sh`
   dependency): it is the one script here installed standalone, outside any
   stack's release directory, and it used to fail with "No such file or
   directory" the moment a real failure tried to trigger it, which is the
   worst possible time to discover a missing dependency.

   **Wire the dead man's switch** (issue #118). A failed backup already lands as
   an `err`-priority journal entry and in `systemctl --failed`, which is three
   places nobody is looking, and none of them catch the case that actually
   matters: a timer that stops firing at all leaves no failure anywhere, it just
   goes quiet. So the three backup units ping healthchecks.io on success and the
   `OnFailure=` handler pings the same check's `/fail`, and the check itself
   complains when a day passes with no word.

   One file, one key, every unit:

   ```
   sudo mkdir -p /etc/canonry
   printf 'HEALTHCHECKS_PING_KEY=%s\n' '<project ping key>' \
     | sudo tee /etc/canonry/backup-alert.env >/dev/null
   sudo chmod 600 /etc/canonry/backup-alert.env
   ```

   The key is a project-wide ping key from healthchecks.io, not a per-check
   UUID, because the check is addressed by slug and each unit's slug comes from
   its own name: `canonry-backup-postgres@prod.service` pings
   `canonry-backup-postgres-prod`. That mapping lives in the unit files
   (`Environment=HEALTHCHECKS_SLUG=...-%i`) and in `backup-alert.sh`'s own
   derivation from `%i`, so adding a fourth backup unit needs no list updated
   anywhere: it pings a check named after itself, and healthchecks answers 404
   rather than quietly attributing the failure to another stack.

   The landing instance's drop-in (`canonry-backup-postgres@landing.service.d/landing.conf`)
   runs `/opt/apps/canonry-landing/prod/current/scripts/deploy/backup-postgres.sh`, the copy
   its own release bundles. That path only exists once the first `landing-v*` release is
   live, so the drop-in is installed on prodbox as a step of that cut-over (see "Cutting
   over the landing's prod"), not before; until then the box keeps the drop-in that points
   at the product's release.

   The three checks (`canonry-backup-postgres-{prod,preview}` and
   `canonry-backup-postgres-landing`) are period one day, grace one hour. A
   new one is created by a first ping with `?create=1`, which is how the
   landing's was made; check the period and grace it got. The grace has to absorb
   the timers' `RandomizedDelaySec=10m` plus a slow dump; an hour is comfortable
   without being useless. A check with no notification integration configured
   fails silently, which defeats the whole point, so set one up before trusting
   this.

   `ALERT_WEBHOOK_URL` still works in the same file for a generic webhook
   (Slack, Discord, Matrix) if one is ever wanted alongside. Both are optional
   and independent: with neither set, the handler writes its journal entry and
   stops, which is what every box did before this existed.

7. **First deploy has nowhere to fall back to.** `release.sh`'s automatic
   rollback only works once a previous release exists. The very first tag for
   a fresh stack should be watched live (`gh run watch`, or the Actions tab);
   if it fails, `docker compose ... logs` on the runner is the first place to
   look, since there is nothing to roll back to yet.

## The landing's image and migrations (LOR-1333)

The landing (`apps/landing`) builds from the **monorepo root**, not from its own
directory, because it depends on the workspace package `@canonry/tokens`:

```
docker build -f apps/landing/docker/Dockerfile \
  --build-arg APP_VERSION=$(git describe --tags --always) \
  --build-arg APP_COMMIT=$(git rev-parse --short HEAD) \
  -t canonry-landing .
```

Same shape as `docker/Dockerfile`: node 26.15.0-alpine, pnpm 11.6.0 through npm (no
corepack), `pnpm fetch` from the lockfile, an offline install filtered to `landing...`,
then `pnpm --filter landing deploy --prod --legacy`. The runtime image holds production
`node_modules`, the adapter-node `build/`, `scripts/migrate.mjs` and `migrations/`, and
nothing of apps/web.

`apps/landing/docker/deploy/compose.deploy.yml` has a one-shot `migrate` service from the
same image (`node scripts/migrate.mjs`) that `landing` waits on with
`service_completed_successfully`, so the schema is migrated before the new code serves,
on every `compose up`, against the stack's existing database. It is idempotent because
`migrate.mjs` keeps a `schema_migrations` table and skips what it recorded; each file and
its bookkeeping row commit in one transaction under an advisory lock. Forward-only, like
the app's: a rollback recreates `landing` and never undoes a migration.

**Adopting the production database.** Prod's database, read on 2026-12-15, holds only 0001:
`waitlist_signup` with `id`, `email` and `created_at`, no rows, and no `schema_migrations`
table. 0002 and 0003 were never applied there, and the live v0.4.0 code writes the consent
columns, so signups on `canonry.io` fail today (postgres logged the failed inserts on
2026-12-11). The first tracked `migrate` run finds an empty `schema_migrations`, re-runs 0001
(a no-op, it is `if not exists`), applies 0002 and 0003 for the first time to the empty table,
and records all three. That repairs signups. It was also proved on a scratch database that
already had a signup with `consent_confirmed_at` set by hand, for any stack that did have
them applied: row count and timestamp unchanged. After that run, files execute once.

`apps/landing/scripts/ci-image-boot.sh` is the boot check: it builds the image, runs the
image's own migrate against an empty Postgres of its own (expects 3 applied, then 0),
boots the image, checks `/healthz` for the built version and `db: true`, and drives the
waitlist form (a failed send still records the signup, HTTP 400 with `mail_failed`). It runs
as preflight's `landing-docker-boot` and in ci.yml's main-only `docker-boot` job. The
landing's preview and prod both ship from this repo (next sections).

## Which origin each app links to (LOR-2255)

The app links to the public site (the terms, "What Canonry is", also in its mails) and the
public site links to the app. Each reads the other's origin when it starts, and unset means
production, so the prod stacks need nothing. The preview stacks need one line each in their
`shared/secrets.env`, or they send a reader to production:

| File                                               | Line                                                      |
| -------------------------------------------------- | --------------------------------------------------------- |
| `/opt/apps/canonry/preview/shared/secrets.env`         | `PUBLIC_SITE_ORIGIN=https://landing-preview.canonry.io` |
| `/opt/apps/canonry-landing/preview/shared/secrets.env` | `PUBLIC_APP_ORIGIN=https://preview.canonry.io`          |

The line is read by the next release or `docker compose up -d` of that stack.

## The landing preview stack (LOR-1327)

`https://landing-preview.canonry.io` is the landing's own non-prod stack, the counterpart
of `preview.canonry.io` for the product. It exists so a landing change can be seen running
before a `landing-v*` tag puts it on prod, and so a merge that touches the landing reaches a real
stack without touching `canonry.io`.

| What                  | Value                                                                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Directory             | `/opt/apps/canonry-landing/preview` (`shared/secrets.env`, `releases/<sha>`, `current`, `DEPLOYED.json`)                                                                                                                        |
| Compose project       | `canonry-landing-preview` (containers `canonry-landing-preview-{landing,postgres}-1`, volume `canonry-landing-preview_pgdata`)                                                                                                  |
| Ports (loopback only) | landing `127.0.0.1:5295`, its Postgres `127.0.0.1:5439`. Prod's are 5195 and 5438. 5296 and 5196 are the product's web                                                                                                          |
| Database              | its own Postgres container and volume, **empty**: `migrate` creates the schema on the first deploy, and nothing is ever copied from prod's signups                                                                              |
| Mail                  | `RESEND_API_KEY` and `MAIL_FROM` are empty on purpose, so this stack records a signup and can never send a mail. A valid email in its form answers `mail_failed` (HTTP 400) after writing the row to the preview database       |
| `ORIGIN`              | `https://landing-preview.canonry.io`                                                                                                                                                                                            |
| Caddy                 | the `landing-preview.canonry.io` block in `/etc/caddy/Caddyfile`, importing `/etc/caddy/upstreams/canonry-landing-preview.conf` (`reverse_proxy 127.0.0.1:5295`), with `encode zstd gzip` and `X-Robots-Tag: noindex, nofollow` |
| DNS                   | Cloudflare, zone `canonry.io`: `A landing-preview -> 152.53.44.195`, DNS only, same as `preview`                                                                                                                                |
| Backups               | none: the database is a rehearsal one and is rebuilt by the migrations. Add `canonry-backup-postgres@landing-preview` only if it ever holds something worth keeping                                                             |

It was installed the way "One-time setup on prodbox" above describes a new stack: the
directory and `shared/` created by hand, `secrets.env` written by hand from
`apps/landing/docker/deploy/secrets.env.example` with a freshly generated URL-safe
`POSTGRES_PASSWORD` (the same value in `DATABASE_URL`; never prod's), the Caddy block added
after a `Caddyfile.bak.<epoch>` backup and a `caddy validate`, and the first release made
by `release.sh --app landing` through the workflow. Nothing under
`/opt/apps/canonry-landing/prod` is read or written by it.

The shared scripts take `--app web|landing` (default `web`): `release.sh` and
`rollback.sh` then use the landing's compose file
(`apps/landing/docker/deploy/compose.deploy.yml`), write `LANDING_IMAGE` instead of
`WEB_IMAGE` into the release's `.env`, and run compose under
`canonry-landing-<stack>`. Rolling the landing preview back by hand:

```
scripts/deploy/rollback.sh --app landing --stack preview \
  --base /opt/apps/canonry-landing/preview --port 5295
```

### Which apps a merge deploys

`deploy.yml` no longer deploys the product to preview on every green `main`. Its
`verify-ci` job asks `scripts/deploy/affected-apps.py` which of the two apps in
`scripts/deploy/apps.json` have build inputs that changed since the commit **their own
preview** reports on `/healthz` (`commit`), and only those go through
`.github/workflows/deploy-app.yml`, one run each, side by side:

- A file counts when it is in the app's own package, in a workspace package the app depends
  on (the `workspace:` dependency graph, transitively), in the app's build files outside a
  package (the product's `docker/Dockerfile` and `docker/deploy/compose.deploy.yml`), or in
  a file every build resolves from (`pnpm-lock.yaml`, the root `package.json`,
  `pnpm-workspace.yaml`, `.node-version`, `.npmrc`, `tsconfig.base.json`, `.dockerignore`).
- So `apps/landing/**` deploys the landing only, `apps/web/**` the product only, a package
  both use (`packages/tokens`) both, a package neither reaches (`packages/bench`) neither,
  and docs, workflows and `scripts/` nothing. A lockfile change deploys both, on purpose:
  reading its importers would be a finer answer, and a redundant preview deploy costs
  minutes where a missed one costs a stale preview nobody notices.
- The baseline is per app and read from the running stack, not from the previous commit, so
  a preview that missed an earlier merge (a cancelled CI run, a failed deploy) is caught up
  by the next merge whatever it touched. A preview that does not answer, or answers with no
  commit this checkout has, is deployed: an unknown baseline is never read as "unchanged".
  The first merge after this landed therefore deploys the landing to a stack that has
  never run.
- A tag deploys the one app it names to prod (see "Release tags"). A manual dispatch
  deploys the one app its `app` input names to the `stack` input (`web` by default)
  without asking the resolver, either app to either stack.
- A dispatch can name a `ref` older than this change, such as a tag to rehearse on preview,
  and it deploys the product exactly as main did. `deploy-app.yml` reads `apps.json` (image
  names, ports, directories) from the workflow run's own commit, because an old ref has
  none, and passes `--app` to `release.sh` only when the ref's copy has it; the source, the
  Dockerfile and the scripts that run are still the ref's. The landing cannot be deployed
  from a ref that predates multi-app deploys, and the run says so.
- The deploy scripts count, because they ship: `release.sh` copies `scripts/deploy` into
  every `releases/<sha>`, and the backup units and restore rehearsals run from
  `current/scripts/deploy`, so a merge that only edits `lib.sh` or `backup-postgres.sh` still
  refreshes both previews. What does not count is what nothing running reads: the
  `test-*` scripts, `fixtures/`, `affected-apps.py` and `apps.json` (the `shipped` entry of
  `apps.json` lists the exclusions). The workflows themselves, `ci.yml` and `deploy*.yml`,
  are not an input either.

`scripts/deploy/test-affected-apps.sh` pins this with fixture commits and runs in ci.yml's
`deploy-scripts` job and in preflight. A new app is one entry in `apps.json` (package,
image name, Dockerfile, stack ports, the directory under `/opt/apps`, its preview
`/healthz`) plus a branch in `lib.sh`'s `app_project_name` and `app_image_var`.

The landing image is pushed to `ghcr.io/fiorelorenzo/canonry-landing`, the public package
the old repository's releases already live in. A package grants write access per
repository, and the first push from this one was refused with `denied: permission_denied:
write_package` until `fiorelorenzo/canonry` was added to the package's "Manage Actions
access" with the Write role (done 2026-12-15). Prodbox pulls it without a login because the
package is public; keep it that way.

## Triggering a deploy

Two triggers, one per stack, and neither needs a human on the box:

```
# preview: merge to main. CI runs, and preview deploys when CI goes green, for the
# apps that merge affected (see "Which apps a merge deploys").
git push origin main

# prod: a tag per app (see "Release tags").
git tag -a app-v0.9.1 -m "app-v0.9.1: what changed"
git push origin app-v0.9.1

git tag -a landing-v0.5.0 -m "landing-v0.5.0: what changed"
git push origin landing-v0.5.0
```

### Release tags (LOR-1328)

Each app releases on its own tag, so shipping one never redeploys the other:

| Tag              | Deploys                                       | Reports on `/healthz` |
| ---------------- | --------------------------------------------- | --------------------- |
| `app-vX.Y.Z`     | the product (`web`) to prod, `app.canonry.io` | `app-vX.Y.Z`          |
| `landing-vX.Y.Z` | the landing to prod, `canonry.io`             | `landing-vX.Y.Z`      |
| a bare `vX.Y.Z`  | nothing                                       | n/a                   |

The bare `v*` tags (the product's `v0.9.0` and the old landing repository's `v0.4.0`) are
history from when one tag meant one app. They stay where they are and trigger nothing;
never delete or move them. `X.Y.Z` is strict digits: `app-v1.0.0-rc.1` or `landing-v2` start
a run that resolves to no app and deploys nothing. The prefixes live in `scripts/deploy/apps.json`
(`tagPrefix`); `scripts/deploy/resolve-release.sh` maps a ref to its app and an app and a
commit to the version it reports, and `scripts/deploy/test-resolve-release.sh` pins both.
Both tags go through the same path: the CI gate (the tagged commit needs a completed green
`ci.yml` run, and the run waits up to 15 minutes for one still going), the image build,
`release.sh --app <app>` into an immutable `releases/<sha>`, the served-version health gate
and the `DEPLOYING.json` crash marker. Tag a commit that is on `main` and already green.
The package version (`apps/landing/package.json`, `0.4.0`) is not read by anything: the tag
is the version.

### Which apps have something to release (LOR-1329)

```
git fetch --tags origin
pnpm release:plan                 # same as scripts/release-plan; read only
scripts/release-plan --tag web    # tags and pushes web's next release
```

For each app the plan lists the commits on `origin/main` (first parent) since its last
release tag that affect it. "Affect" is the resolution preview deploys use
(`scripts/deploy/affected-apps.py`: the app's package and the workspace packages it depends
on, its build files, the shipped deploy scripts, the global files), so a docs-only merge
or the other app's code never shows up. The next version comes from the Conventional
Commit types, the highest wins: `feat` is a minor; `fix`, `perf`, `refactor`, `chore`,
`build` are a patch (the commit touched something the app builds from, so it ships);
`!` after the type or a `BREAKING CHANGE:` footer is a major, but a minor while the app is
still `0.x`; `docs`, `test`, `ci`, `design` and `spike` alone propose no release. The
notes are grouped by type, each line with its PR number.

The default pushes nothing. `--tag <app>` (`web` or `landing`) is the only way it tags:
it takes the newest commit since the app's last tag whose CI passes `verify-ci.sh
--require all` (a red or still-running head is skipped for its parent), plans the app up
to that commit so the tag and its notes agree, creates the annotated tag there with the
notes as its message and pushes it, which starts the release above. It refuses, tagging
nothing, when no commit is green, when the app has nothing to release, or when the tag
exists. `scripts/deploy/test-release-plan.sh` pins this on a fixture repo.

`preview` hangs off `workflow_run` on CI rather than off a push to `main`, which
is worth knowing before you edit the workflow and "simplify" it. The gate refuses
a commit whose CI run is not a _completed_ success, and a push trigger races CI
instead of following it, so every preview deploy would fail on a run still in
progress. Letting CI's own completion be the trigger costs nothing and cannot
race. A red main deploys nothing: `workflow_run` fires on any completion, and the
`if` on the first job is what turns a failed CI into a skipped deploy.

The version string differs between the two, deliberately. A tag is its own
version, so prod's `/healthz` and `DEPLOYED.json` read `app-v0.9.1`. A commit on main
has no tag, so preview reads `git describe` against that app's own tags, for example
`app-v0.9.0-12-g1a2b3c4` for the product and `landing-v0.4.0-3-g1a2b3c4` for the landing:
twelve commits past the app's last release, at that commit. That is the number to quote
when somebody asks what preview is running. The string is the Docker build-arg
`APP_VERSION`, which the app serves as `version` on `/healthz`, and the health gate
compares what is served with what was built. An app with no release tag of its own yet
reports the short sha.

To redeploy an already-green commit, or to put a tag on `preview` before it goes
to prod, use the workflow's manual dispatch with the `stack` input, the `app` input
(`web` or `landing`) and optionally a `ref`. Dispatch beats both defaults, so `stack:
preview` with `ref: app-v0.9.1` is how a release gets rehearsed on preview first. A dispatch
is for a commit CI has already judged: the CI gate looks for a completed run of `ci.yml`
for that exact sha, and for a branch commit that run is `gh workflow run ci.yml --ref
<branch>`.

Deploys are serialised per stack (`concurrency`; a preview wave is cancelled and a prod
or dispatch run is queued): a
release is a symlink flip plus a container recreate on a real box, so two
overlapping runs against one stack is the single thing that can leave it half
moved. Two merges to main in quick succession deploy in order.

## Cutting over the landing's prod (LOR-1328)

`canonry.io` was served by releases of the old `fiorelorenzo/canonry-landing` repository
(`v0.4.0`). The first `landing-v*` tag from this repository takes over the same stack, in
place, with the same database. Nothing is moved: `release.sh --app landing --stack prod`
writes into the layout that already exists.

What the new release reuses, checked read-only against prodbox on 2026-12-15:

|                 | Old repository                                                                                   | This repository                                                                     |                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Stack directory | `/opt/apps/canonry-landing/prod`                                                                 | `<DEPLOY_BASE_DIR>/../canonry-landing/prod`, the variable being `/opt/apps/canonry` | same                                                                  |
| Compose project | `canonry-landing-prod`                                                                           | `app_project_name landing prod`                                                     | same, so the same `canonry-landing-prod_pgdata` volume and containers |
| Secrets         | `shared/secrets.env`                                                                             | `shared/secrets.env`                                                                | same file, never written by a script                                  |
| Image           | `ghcr.io/fiorelorenzo/canonry-landing@sha256:...`                                                | same image name, by digest, tags `<version>` and `<sha>`                            | same                                                                  |
| `.env`          | `LANDING_IMAGE`, `APP_VERSION`, `APP_COMMIT`                                                     | same three                                                                          | same                                                                  |
| Port            | `127.0.0.1:5195`                                                                                 | `apps.json` `ports.prod`                                                            | same                                                                  |
| `DEPLOYED.json` | stack, release, version, commit, image, deployed_at, deployed_by, previous_release, status, note | same writer, same fields                                                            | same format                                                           |
| Release dirs    | `releases/<sha>` with `scripts/deploy` bundled                                                   | same                                                                                | same                                                                  |

What differs, all of it intended:

- **A `migrate` service.** The compose file of the new release runs `scripts/migrate.mjs` before
  `landing` starts. Prod's database has only 0001 and no `schema_migrations` table, so the
  first run records 0001 and applies 0002 and 0003 for the first time to an empty table, which
  is what repairs the failing signups; after that each file runs once. It is the only thing
  that touches the data.
- **The `landing` container is recreated** (its compose config changed: a new `depends_on`), so
  expect a few seconds of 502 from Caddy. Postgres is not recreated, its definition is
  identical.
- **The version string** is `landing-v0.5.0`, not `v0.4.0`. `/healthz` and `DEPLOYED.json` carry it;
  nothing else reads it.
- **`DEPLOYED.json` names a commit of another repository** (`6aae040...`). The supersede gate in
  `release.sh` fetches that commit once; origin saying it has no such object makes this a forward
  deploy (LOR-1363), while any other fetch error or a shallow checkout fails the run.
- **The backup unit** runs the script bundled in the landing's own release, see step 5.
- **The old repository** stops deploying by itself only because nobody pushes a tag there: its
  `deploy.yml` still fires on `v*`. Archive it (or disable its workflow) at step 8.

### What to run

Before the tag:

1. Everything is on `main` and green, and `landing-preview.canonry.io/healthz` serves a
   `landing-v*-N-g<sha>` version built from the commit you are about to tag (rehearsed from
   the branch; `workflow_dispatch`, `app: landing`, `stack: preview`, `ref: <sha>`).
2. Read the stack before touching it, and keep the output:
   ```
   ssh prodbox 'cat /opt/apps/canonry-landing/prod/DEPLOYED.json; ls -l /opt/apps/canonry-landing/prod; curl -s localhost:5195/healthz; docker ps --format "{{.Names}}\t{{.Image}}" | grep landing-prod'
   ```
   It must say `v0.4.0`, `status: healthy`, project `canonry-landing-prod`, port 5195.
3. Take a dump now: `ssh prodbox 'sudo systemctl start canonry-backup-postgres@landing.service'`, then check
   `/opt/apps/canonry-landing/prod/backups/status/` says success and the dump is there. The old
   drop-in is still installed at this point, which is why this works.
4. Count the signups and list the table's columns, for comparison afterwards (stdin, never a nested `-c`):
   ```
   ssh prodbox 'docker exec -i canonry-landing-prod-postgres-1 sh -c "psql -U \$POSTGRES_USER -d \$POSTGRES_DB -At"' <<< 'select count(*) from waitlist_signup;'
   ```

Cut over:

5. `git tag -a landing-v0.5.0 -m "landing-v0.5.0: first release from the monorepo" <sha on main> && git push origin landing-v0.5.0`.
   Watch it (`gh run watch`): `verify-ci` resolves `landing` only, builds, deploys, the migrate
   one-off logs `applied 3 of 3 migrations`, and the gate passes on `landing-v0.5.0`.
6. After it is green:
   - `curl -s https://canonry.io/healthz` says `landing-v0.5.0`, `db: true`, the commit you tagged;
     load `/`, `/it` and submit nothing.
   - `DEPLOYED.json` says `landing-v0.5.0`, `healthy`, `previous_release` the old `6aae040...`.
   - The signup count from step 4 (0 today) did not drop, `select count(*) from schema_migrations` is 3, and
     `\d waitlist_signup` now shows the consent columns. Submit one real signup on `/` and check
     it lands; that is the fix this release carries.
   - `docker ps` shows `canonry-landing-prod-landing-1` and `-postgres-1` (the postgres
     container's start time did not move) and no leftover `-migrate-1`.
   - `ls /opt/apps/canonry-landing/prod/current/scripts/deploy/backup-postgres.sh` exists.
7. Move the backup drop-in to the new path (only now: before the release the path does not
   exist and the timer would fail). Run this from a checkout of this repository at the
   released tag (`git clone`/`git checkout landing-v0.5.0` anywhere on prodbox, for example
   `/home/prod/canonry`; the release bundles `scripts/deploy` but not the drop-in):
   ```
   sudo install -d /etc/systemd/system/canonry-backup-postgres@landing.service.d
   sudo cp docker/deploy/systemd/canonry-backup-postgres@landing.service.d/landing.conf /etc/systemd/system/canonry-backup-postgres@landing.service.d/
   sudo systemctl daemon-reload && sudo systemctl start canonry-backup-postgres@landing.service
   ```
   If the landing timer was never enabled on this box, also `sudo systemctl enable --now canonry-backup-postgres@landing.timer`.
   Check the new dump and the status file, and that `systemctl cat` shows the new `ExecStart`.
8. Disable the old repository's deploy workflow (`gh workflow disable deploy.yml -R fiorelorenzo/canonry-landing`)
   so a stray `v*` tag there cannot reach prod. Its tags stay.

### Rolling back

- **The release failed the gate**: nothing to do, `release.sh` flips back to `6aae040...` and recreates
  the container itself, and the run fails. The database kept its `schema_migrations` rows, which
  the old release ignores.
- **It passed the gate but is wrong**: `scripts/deploy/rollback.sh --stack prod --app landing --port 5195
--base /opt/apps/canonry-landing/prod` from `current` (or `--to 6aae040...`). That is the old
  image under its old compose file; `--remove-orphans` drops the migrate one-off. Then, if step 7
  already ran, the drop-in still works for as long as `current/scripts/deploy` exists in the
  release you are on, which an old release does (it bundled `scripts/deploy` as well, without
  `backup-postgres.sh`): put the old drop-in back from git (`git show 0b78674:docker/deploy/systemd/canonry-backup-postgres@landing.service.d/landing.conf`).
- **The data**: restore only from the step 3 dump, with `restore-postgres.sh`, and only for a damaged
  database. A bad page is not a reason.

The product's first `app-v*` release needs no cut-over: `app.canonry.io` keeps serving `v0.9.0` until
`app-v0.9.1` (or whichever is next) is tagged on a green `main` commit, and goes through the
unchanged `web` path; tag it, watch the run, check `/healthz` says `app-vX.Y.Z` and
`DEPLOYED.json` the same, and roll back with `rollback.sh --stack prod --base /opt/apps/canonry/prod`.

## A killed deploy recovers itself

`release.sh` and `rollback.sh` write `DEPLOYING.json` at the stack's root before
flipping `current`, and delete it once the health gate has resolved either way. Its
fields: `kind` (`release` for a new release, `rollback` for an older one that was
already confirmed once), `stack`, `sha` (the target release), `version`, `image`,
`from_release` (what was live before, or null) and `started_at`. A run killed in
between (a lost SSH session, a dead runner) leaves the marker behind, with `current`
on a release nobody verified while `DEPLOYED.json` still names the previous one as
healthy.

The next run of either script finds the marker first and flips back to the release
`DEPLOYED.json` confirmed, waits for its health gate, rewrites `DEPLOYED.json`, then
removes the marker before doing its own work. For `kind: release` it also deletes the
unverified release directory (never the confirmed release or its `previous_release`),
so rerunning the same sha deploys it instead of stopping at "release already exists".
A rollback's target and a marker with no `kind` are never deleted.

- **First deploy killed.** With no `DEPLOYED.json` nothing was ever confirmed, so
  there is nothing to flip back to: the run discards the unverified release directory,
  removes the marker and carries on, and the new deploy replaces whatever is running.
- **Auto-rollback whose compose up failed.** `release.sh` keeps the marker in that
  case, so the next run recovers again.
- **A marker that is not valid JSON or has no `sha`** stops the run with a message
  naming the file. Check what is serving, then delete `DEPLOYING.json` by hand.
- **Recovery fails its own gate.** The marker stays and the run exits non-zero, so the
  host is never built upon blind. Verify by hand what the host serves (`curl
http://127.0.0.1:<port>/healthz`, `docker compose ps`), fix or roll it to a release
  you trust, and once you are satisfied delete `DEPLOYING.json`; the next run proceeds.

## Manual rollback

```
scripts/deploy/rollback.sh --stack prod --base /opt/apps/canonry/prod
```

Without `--to`, this reads `previous_release` out of `DEPLOYED.json` and
rolls back to it: a symlink flip plus `docker compose up -d`, then the same
health gate a forward deploy uses, then a new `DEPLOYED.json` entry recording
the rollback. To roll back further than one step, list what is on disk and
name the target:

```
ls /opt/apps/canonry/prod/releases
scripts/deploy/rollback.sh --stack prod --base /opt/apps/canonry/prod --to <sha>
```

Rollback is a symlink flip plus a container recreate, nothing else: it never
touches Postgres's data, so it never undoes a migration or reverts data.
A release that shipped a destructive migration is not something a rollback
alone fixes. For the same reason it never changes a database's major: a target
release whose Postgres image is not the major the volume holds is refused (see
"Moving a stack to a new Postgres major"), and getting back to an older major is a
restore, not a rollback.

## Backups

`canonry-backup-postgres@<stack>.timer` runs once a day (03:15 UTC,
`RandomizedDelaySec=10m`), `Persistent=true` so a run prodbox missed while down
still happens on next boot. It is installed once and covers both stacks via
systemd's `%i`. Postgres holds everything a stack has but its files, the search
vectors included (`lore_point`, `prompt_point`).

**Taking a backup by hand** is the same command the timer runs, so there is
nothing special to remember at three in the morning:

```
/opt/apps/canonry/prod/current/scripts/deploy/backup-postgres.sh \
  --container canonry-prod-postgres-1 \
  --out-dir /opt/apps/canonry/prod/backups/postgres \
  --status-dir /opt/apps/canonry/prod/backups/status
```

Run it as `prod`, without `sudo`: `prod` already owns
`/opt/apps/canonry/<stack>` and is in the `docker` group, so nothing here
needs root. Running it as root instead still works but leaves root-owned
files behind that a later `prod`-owned run cannot prune; if triggering
through systemd instead of the script directly, `sudo systemctl start
canonry-backup-postgres@prod.service` still lands owned by `prod`, because
the unit itself sets `User=prod`.

Each backup writes into `/opt/apps/canonry/<stack>/backups/postgres`
and, on every run whether it succeeds or fails, a status file under
`/opt/apps/canonry/<stack>/backups/status/postgres-last-run.json`.
That status file is the first thing to check, since a missing or stale one is
itself a signal something stopped running:

```
cat /opt/apps/canonry/prod/backups/status/postgres-last-run.json
systemctl status canonry-backup-postgres@prod.service
journalctl -u canonry-backup-postgres@prod.service --since -2d
```

A failed run also triggers `canonry-backup-alert@.service` (systemd's
`OnFailure=`), which writes an `err`-priority journal entry
(`journalctl -p err`) and, if `/etc/canonry/backup-alert.env` sets
`ALERT_WEBHOOK_URL`, posts to it. `systemctl --failed` shows any backup unit
stuck in a failed state. **As of this writing `/etc/canonry/backup-alert.env`
does not exist on prodbox**, so a failure is recorded (journal, status file,
`systemctl --failed`) but nothing pushes it to a person yet. The same gap
exists for every other app's backup job on this box already: loombox's
`relay-backup.service` points its own `OnFailure=` at
`status-email-admin@%n.service`, and that unit is not installed either.
Closing it needs one destination for `ALERT_WEBHOOK_URL` (a Slack/Discord/
Matrix incoming webhook, or a healthchecks.io dead-man's-switch URL both
work with the plain `curl -X POST` this script already does): that is the one
thing still missing for a failure to actually reach a person.

Every file and directory a backup run creates is owned by `prod` and mode
700/600 (`UMask=0077` on the systemd units; `backup-postgres.sh` additionally
`chmod`s the dump right after `docker cp`, since `docker cp` copies the
source file's mode from inside the container rather than respecting the
caller's umask, and would otherwise leave a full plaintext copy of the
database world-readable). `backups/` is a plain top-level directory next to
`releases/` and `current/`, not inside either, the same shape this box's
other apps already exclude by name from their own rsync-based deploys
(`--exclude '/backups'` in loombox's and mastro's `scripts/deploy-prod.sh`),
so it stays out of any release artifact and out of anything that syncs one.

**Retention: 14 daily copies per stack, pruned by the script itself**
(`find ... -mtime +14` inside `backup-postgres.sh`, no separate cron job, no
manual cleanup needed or expected). What fills a dump is the search vectors:
about 10 KB per point, compressed (2,364 points dumped to 22 MB, measured for
LOR-1766), so 14 copies of a stack with 10,000 points take about 1.4 GB. They
are rebuilt from the entries by the backfill sweep and the backup carries them
anyway, so a restore answers searches at once. Watch `du -sh
/opt/apps/canonry/*/backups` in the same breath as the status files, and lower
`--retain-days` (an argument on the systemd unit's `ExecStart=`) before the box
runs short.

Postgres backups are `pg_dump -Fc` (custom format, already compressed).

## Restoring, at three in the morning

Real disaster recovery, in order. **Measured cost of this whole procedure:
about 12 seconds of web downtime** (`docker stop` to a passing `/healthz`
again), timed for real on preview during the issue #98 rehearsal below
against a roughly 105 KB Postgres dump. Downtime scales with dump size, so treat 12 seconds as a floor once real data is involved, not a
promise.

1. **Confirm what is actually broken** before touching anything: is the web
   container down (that is a rollback, not a restore, see above), or is data
   gone or corrupted in Postgres?

2. **Stop the web container** so nothing writes against a database
   mid-restore, and so `dropdb` below has no active connections to fight:

   ```
   docker stop canonry-prod-web-1
   ```

3. **Find the backup to restore.**

   ```
   ls -t /opt/apps/canonry/prod/backups/postgres | head -5
   ```

4. **Restore Postgres.** `restore-postgres.sh` never drops anything on its
   own; if the target database already has bad data in it (the usual case:
   this is disaster recovery, not a fresh box), drop and recreate it first so
   `pg_restore` writes into something empty rather than fighting existing
   rows. Read the container's own credentials rather than typing them, the
   same way the backup and restore scripts do, so nothing here echoes a
   secret:

   ```
   PGUSER=$(docker exec canonry-prod-postgres-1 printenv POSTGRES_USER)
   PGDB=$(docker exec canonry-prod-postgres-1 printenv POSTGRES_DB)
   PGPW=$(docker exec canonry-prod-postgres-1 printenv POSTGRES_PASSWORD)
   docker exec -e PGPASSWORD="$PGPW" canonry-prod-postgres-1 dropdb -U "$PGUSER" "$PGDB"
   docker exec -e PGPASSWORD="$PGPW" canonry-prod-postgres-1 createdb -U "$PGUSER" "$PGDB"
   scripts/deploy/restore-postgres.sh \
     --container canonry-prod-postgres-1 \
     --dump /opt/apps/canonry/prod/backups/postgres/canonry-<timestamp>.dump \
     --target-db "$PGDB"
   ```

5. **Bring the web container back**:

   ```
   docker start canonry-prod-web-1
   curl -s http://127.0.0.1:<WEB_PORT>/healthz | jq .
   ```

## Restore rehearsal (run this periodically, not just once)

SPEC.md and AGENTS.md both say a backup nobody has restored is not a backup.
`restore-postgres.sh` has a mode that proves a backup actually restores
without touching anything live:

It restores into a throwaway database on the same server and
compares every table's row count against the real source database, then
drops the scratch database:

```
scripts/deploy/restore-postgres.sh --rehearse \
  --container canonry-prod-postgres-1 \
  --dump /opt/apps/canonry/prod/backups/postgres/<latest>.dump \
  --source-db canonry
```

It exits non-zero and prints exactly which table did not match if the
rehearsal fails.

## The restore rehearsal, run for real on prodbox (issue #98)

I ran the non-destructive rehearsal above against real prodbox data,
then went further, on preview only, never on prod: a real drop and restore
with a marker row, because a script exiting zero is not the same claim as a
person's data actually coming back.

**Postgres.** I backed up preview's real database, inserted a `universe` row
with an obvious marker name, took a second backup (the one carrying the
marker), then for real: stopped preview's web container, dropped the live
`canonry` database, recreated it empty, and restored the marker-bearing dump
into it.

```
$ backup-postgres.sh --container canonry-preview-postgres-1 ...
backup complete: .../canonry-20260814T211142Z.dump (108252 bytes, 0s)

$ psql ... -c "insert into universe (...) values (..., 'CANONRY BACKUP
  REHEARSAL MARKER 2026-08-14T21:11:42Z', 'backup-rehearsal-20260814211142',
  'homebrew', '', true) returning id, name, slug, kind;"
                  id                  |                    name                    |              slug
 4749579c-41b9-4459-adf0-d30bbe374481 | CANONRY BACKUP REHEARSAL MARKER ...        | backup-rehearsal-20260814211142
INSERT 0 1

$ backup-postgres.sh --container canonry-preview-postgres-1 ...   # backup #2, carries the marker
backup complete: .../canonry-20260814T211143Z.dump (108430 bytes, 0s)

$ docker stop canonry-preview-web-1
canonry-preview-web-1

$ docker exec canonry-preview-postgres-1 dropdb -U canonry canonry
$ docker exec canonry-preview-postgres-1 psql -U canonry -l | grep canonry
(not listed -- confirmed gone)
$ docker exec canonry-preview-postgres-1 createdb -U canonry canonry

$ restore-postgres.sh --container canonry-preview-postgres-1 \
    --dump .../canonry-20260814T211143Z.dump --target-db canonry
restore complete: canonry

$ docker start canonry-preview-web-1
$ curl -s http://127.0.0.1:5296/healthz
{"status":"ok","version":"v0.1.1","commit":"81ffefcd...","db":true}
downtime: 12 seconds

$ psql ... -c "select id, name, slug, kind, created_at from universe
  where slug = 'backup-rehearsal-20260814211142';"
 4749579c-41b9-4459-adf0-d30bbe374481 | CANONRY BACKUP REHEARSAL MARKER ... | backup-rehearsal-20260814211142
(1 row)

$ diff tables_before.txt tables_after.txt && echo "table list IDENTICAL before/after restore"
table list IDENTICAL before/after restore   # 35 tables, same set before and after
```

The marker survived a real drop and restore, all 35 tables came back
identical, and the whole procedure (stop, drop, recreate, restore, start,
wait for a green `/healthz`) took 12 seconds. I deleted the marker row
afterward so preview's data is clean again.

**A bug the rehearsal caught before it shipped further.**
`backup-postgres.sh`'s `docker cp` left the dump at mode 644 (world-readable)
regardless of the systemd unit's `UMask=0077`, because `docker cp` copies the
source file's mode from inside the container rather than respecting the
caller's umask. Fixed with an explicit `chmod 600` right after the copy.
Separately, `backup-alert.sh` sourced a sibling `lib.sh` by relative path,
but the documented install step copies only `backup-alert.sh` itself to
`/usr/local/bin`, standalone: the first time `OnFailure=` actually tried to
run it, it failed with "No such file or directory" instead of alerting.
Fixed by making `backup-alert.sh` self-contained, since it only ever used
one three-line `log()` helper out of all of `lib.sh`. A third: running
either backup script by hand (which "taking a backup by hand" above
recommends) inherited whatever ambient umask the caller's shell had --
`002` for an interactive `ssh prod@prodbox` session on this box -- instead
of the systemd unit's `UMask=0077`, and left a run directory and its
files group- and world-readable (775/664) the first time this was
actually tried by hand rather than through the timer. Fixed with an
explicit `umask 077` at the top of the backup script, so the safe permissions no longer depend on who calls
them or how. Proved the `OnFailure=` fix by deliberately failing a backup
unit and watching the alert fire for real:

```
$ sudo systemctl start canonry-backup-postgres@doesnotexist.service
Job for canonry-backup-postgres@doesnotexist.service failed [...]
$ sudo journalctl -p err -t canonry-backup-alert --since "-2 min"
canonry backup unit failed: canonry-backup-postgres@doesnotexist.service (host prodbox)
```

## Moving a stack to a new Postgres major (LOR-1223)

A Postgres server opens only the data directory a server of its own major initialised:
`postgres:18` on a volume Postgres 16 wrote exits with `database files are incompatible with
server`. Compose finds that out after it has recreated the container, so a release that
carried the new image onto an old volume would replace a healthy database with one that
crash-loops, leave the old `web` container waiting on it until the health gate gave up, and only
then roll back. Three things make that a refusal instead:

- **The major is the stack's own setting.** `pgvector/pgvector:pg${POSTGRES_MAJOR:-18}-trixie` in the
  product's deploy compose file and `postgres:${POSTGRES_MAJOR:-18}` in the landing's, with `POSTGRES_MAJOR` read from the stack's `shared/secrets.env` (a copy of it
  is each release's `.env`). Absent, a stack runs the major the compose file names. A stack
  whose volume holds an older major puts that number there, `POSTGRES_MAJOR=16`, and keeps
  deploying code on it until its data has been moved.
- **One layout for every major.** Every compose file pins `PGDATA` to
  `/var/lib/postgresql/data`, the path every major up to 17 used. Postgres 18's image
  defaults to `/var/lib/postgresql/18/docker` and refuses to start when the volume is mounted
  at `.../data`, so without the pin a volume's layout, and where its `PG_VERSION` sits,
  would depend on the image.
- **The guard.** `check_postgres_volume` in `scripts/deploy/lib.sh` resolves the release's own
  compose file with `docker compose config` (so the pin, the project name and the volume name
  are the ones `up` would use), reads the image's major, and reads `PG_VERSION` from the data
  volume with the release's own image, read-only. `release.sh` runs it after writing the
  release directory and before the marker, the flip and `compose up`; `rollback.sh` runs it on
  its target before the marker. A mismatch exits non-zero naming the volume, both majors and the
  two ways out, removes the release directory this run wrote, and has touched nothing else: no
  `DEPLOYING.json`, `current` and `DEPLOYED.json` as they were, no container recreated, and the
  same sha deploys as soon as the stack is ready. The two other places that put an older
  release back run it too: `release.sh`'s automatic rollback after a failed health gate, and the
  crash recovery at the start of every run. When it refuses there, the stack stays as it is
  (an older release's image would take the new data's database down): the failed release is
  recorded in `DEPLOYED.json` as `unhealthy` and its marker cleared, so the next release goes
  forward; a recovery stops and keeps its marker for a person to look at. A volume that does not exist, or exists
  without a cluster in it, is fresh and passes. Anything the guard cannot read (docker failing,
  an image tag that names no major) is a refusal too: a check that passes when it cannot look is
  no check. `scripts/deploy/test-postgres-major.sh` pins all of it against the real compose
  files with docker stubbed; it runs in `ci.yml`'s `deploy-scripts` job and in preflight.

The guard sees only stacks released through these scripts. The dev, preflight and
`docker/compose.yml` stacks have no guard: a volume written by Postgres 16 under a `postgres:18`
compose file fails to start with Postgres's own message, and `docker compose down -v` once
fixes it (dev databases are rebuilt by the migrations and the seed).

### The procedure

For a major `N` to `M`, per stack, with the compose bump not yet merged:

1. **Pin before the bump merges.** Add `POSTGRES_MAJOR=N` to the stack's `shared/secrets.env`
   (a plain edit; releases copy the file at release time, so it applies from the next release).
   Merging then deploys the new compose file onto every stack unchanged: preview deploys
   keep running Postgres `N`, green. Without the pin the deploy is refused and red, safe but
   noisy, and every merge that touches the app does the same until the stack is moved.
2. **Back up, and prove it restores.** The stack's own backup unit
   (`sudo systemctl start canonry-backup-postgres@<stack>.service`, the landing's is
   `@landing`), then the status file under `backups/status/`, then
   `restore-postgres.sh --rehearse` against the dump. This is also the dump the move restores.
3. **Move the data**, one of:
   - _The database can be rebuilt_ (a preview, an empty or throwaway one): stop the stack, remove
     its volume and let the next deploy create it at the new major.
     ```
     docker compose --project-name <project> --project-directory <base>/current \
       -f <base>/current/compose.yml down        # never -v
     docker volume rm <project>_pgdata
     ```
   - _The data must survive_ (the landing's prod holds real signups): stop the writers, dump,
     keep a cold copy of the old volume, create the new one at the new major from the
     repository's own compose file, restore into it, and compare every table's row count
     between old and new before anything is removed for good. Every `docker compose` here names
     the project and takes the compose file and `.env` of the release that is live
     (`<base>/current`), because even `down` refuses a file whose image variable is unset.
     ```
     P=<project>; B=<base>; C=$P-postgres-1; DB=<database>      # e.g. canonry-landing-prod
     live() { docker compose --project-name $P --project-directory $B/current -f $B/current/compose.yml "$@"; }
     counts() { docker exec -i $C psql -U "$(docker exec $C printenv POSTGRES_USER)" -d $DB -At; }
     counts <<'SQL' > before.txt
     select format('select %L, count(*) from %I.%I', schemaname || '.' || tablename, schemaname, tablename)
     from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by 1 \gexec
     SQL
     live stop <the app service>                                  # nothing writes from here on
     $B/current/scripts/deploy/backup-postgres.sh --container $C --out-dir $B/backups/postgres --status-dir $B/backups/status
     live down                                                    # removes the containers, never -v
     docker run --rm -v ${P}_pgdata:/pgdata:ro alpine tar czf - -C /pgdata . > $B/backups/pgdata-pg<N>-$(date -u +%Y%m%dT%H%M%SZ).tar.gz
     docker volume rm ${P}_pgdata
     <IMAGE_VARIABLE>=unused POSTGRES_MAJOR=<M> docker compose --project-name $P \
       -f <checkout>/<app's compose.deploy.yml> --env-file $B/shared/secrets.env up -d --no-deps postgres
     $B/current/scripts/deploy/restore-postgres.sh --container $C --dump <the dump above> --target-db $DB
     counts <<'SQL' > after.txt
     ...the same query...
     SQL
     diff before.txt after.txt && docker exec $C psql -U <user> -d $DB -Atc 'select version()'
     ```
     `<IMAGE_VARIABLE>` is `LANDING_IMAGE` or `WEB_IMAGE`; the value is never used, compose only
     insists on one. The tarball is written by the shell, not by the container, so it belongs to
     `prod` and `backups/` stays prunable. The inline `POSTGRES_MAJOR=<M>` beats a pin left in the
     secrets file. This was rehearsed end to end (dump, volume swap, restore, identical counts,
     and the reverse from the tarball) on a throwaway stack under the landing's real compose files.
4. **Unpin and deploy.** Delete the `POSTGRES_MAJOR` line (or set it to `M`) and release a new
   sha, because a release's `.env` is a copy taken when it was written: a tag for prod, a merge
   or `workflow_dispatch` for preview. The guard reads the volume, finds `M` and lets it
   through. Check `select version();` in the container and `/healthz`.
5. **Rolling back a move** is a restore, in the other direction: stop the stack, remove the new
   volume, create it again from the cold copy (`tar xzf` into a fresh volume) or restore the dump
   into a Postgres `N`, put `POSTGRES_MAJOR=N` back in the secrets file and release again (or
   `rollback.sh` to the last release of major `N`, which the guard accepts once the volume holds
   `N` again). `rollback.sh` alone, over data already at `M`, is refused, on purpose.

## Recreating a stack on the migration baseline (LOR-1224)

The product's first 58 migrations were squashed into `packages/db/migrations/0000_baseline.sql`
(schema and seed rows, the same `pg_dump --schema-only` as the chain it replaced). A database
that recorded the old chain in `drizzle.__drizzle_migrations` cannot take the baseline, and it
is not made to: the `migrate` service of the release that carries it exits non-zero with `this
database recorded N migration(s) but not 0000_baseline ... Recreate the database` before
writing anything, `compose up` fails, and `release.sh` rolls back to the release it came from
(its `migrate` is the old chain's, which still passes). So a stack moves to the baseline by
being recreated, which was approved for the product's preview and prod stacks (LOR-1225):

1. Back the stack up first, whatever it holds: the Postgres backup unit, and a tar
   of each volume next to them (`docker run --rm -v <project>_<volume>:/v:ro alpine tar czf - -C
/v . > <base>/backups/<volume>-<utc>.tar.gz`, written by the shell so `prod` owns it).
2. Stop the stack and remove its volumes, `pgdata` and `appdata`. A fresh Postgres alone
   would leave media files that name universes which no longer exist.
   ```
   docker compose --project-name <project> --project-directory <base>/current -f <base>/current/compose.yml down   # never -v
   docker volume rm <project>_pgdata <project>_appdata
   ```
3. Release the commit that carries the baseline, by merge for preview or a tag for prod. The
   guard sees no volume and passes, compose creates them, `migrate` applies the baseline on an
   empty database, and `/healthz` gates as usual.
4. The sample world is not part of a deploy. Nothing seeds a fresh stack beyond the baseline's
   own catalogue rows, so there are no accounts and no universes until somebody signs up and
   loads one (`packages/db/src/seed-fixture.ts --sample-world-only`, then `publish-world.ts`,
   see `docs/ux/SAMPLE-WORLD.md`).

The landing's database is never recreated: it has its own migrations (`apps/landing/migrations`)
and none of this touches it.

## Moving a stack's vectors into Postgres (LOR-1766)

The release that carries migration `0022_lore_points` keeps the search vectors in Postgres with
`pgvector` and has no Qdrant service. Nothing is copied from Qdrant: the backfill sweep embeds
every entry again. Preview takes it first, on the merge, so its steps 1 and 2 are done **before
merging**; prod takes it on its next `app-v*` tag. In this order, per stack:

1. **Back up Postgres** (`sudo systemctl start canonry-backup-postgres@<stack>.service`) and
   check `backups/status/postgres-last-run.json`.
2. **Remove the Qdrant backup timer**, or it fails every night once the container is gone:
   `sudo systemctl disable --now canonry-backup-qdrant@<stack>.timer`, and pause or delete the
   `canonry-backup-qdrant-<stack>` check on healthchecks.io. After both stacks have moved,
   delete `/etc/systemd/system/canonry-backup-qdrant@.{service,timer}` and `daemon-reload`.
3. **Deploy.** `compose up` recreates `postgres` on `pgvector/pgvector:pg<major>-trixie` before
   `migrate` runs, so the extension is there when `0022` creates it; on an image without it,
   `migrate` fails and `release.sh` rolls back. The image is the same PostgreSQL build on the
   same Debian (`18.7-1.pgdg13+5`, glibc 2.41, as the official `postgres:18`), so the data
   directory opens as it is and no index on text has to be rebuilt. `--remove-orphans` removes
   the `qdrant` container and **keeps its volume**. The lines `QDRANT_URL` and `QDRANT_PORT`
   left in `shared/secrets.env` are read by nothing and can be deleted.
4. **Check.** Both queries in the `postgres` container:
   ```
   select datcollversion, pg_database_collation_actual_version(oid) from pg_database
     where datname = current_database();                     -- the two are equal
   select extversion from pg_extension where extname = 'vector';
   ```
5. **Watch the sweep.** It runs as soon as the web container is up and every minute after,
   and a pass schedules 25 entries every 5 seconds:
   ```
   select status, entities_total, entities_missing, last_error
     from universe_index_backfill order by requested_at desc limit 10;
   select count(*) from lore_point where point_kind = 'entity';    -- reaches count(*) from entity
   ```
   Until a world is done, a GM of it gets answers from the entries' own words: Ask and
   `search_canon` find no passage by meaning, and table mode's search says nothing is indexed
   yet. The media similarity caches start empty, so a repeated prompt is generated once more.
6. **Before removing the old volume**, check that no world holds wiki pages, which the sweep
   does not rebuild (nothing in the product crawls a wiki again):
   ```
   select universe_id, name, chunk_count from data_source
     where chunk_count > 0 and name <> 'Own canon';
   ```
7. **Remove the volume**, by hand and only when you are done with a way back:
   `docker volume rm canonry-<stack>_qdrantdata`.

**Rolling back** to a release from before the move, by `rollback.sh` or by `release.sh` itself
after a failed health gate, puts Qdrant back with its old volume and Postgres back on
`postgres:<major>`. The old code never reads the new tables, but that image cannot load
`pgvector`: `pg_dump` and `ANALYZE` fail on them, so **the nightly backup fails for as long as the
stack stays rolled back** until they are dropped. After any such rollback, as `prod`:

```
docker exec canonry-<stack>-postgres-1 psql -U canonry -d canonry -v ON_ERROR_STOP=1 \
  -c "drop table lore_point, prompt_point" -c "drop extension vector" \
  -c "delete from drizzle.__drizzle_migrations where created_at = 1798119979167"
sudo systemctl start canonry-backup-postgres@<stack>.service    # must succeed
```

The last statement forgets `0022_lore_points`, so that rolling forward again creates the tables
anew and the sweep fills them. That works only while `0022` is the newest migration: the runner
applies what is newer than the last one recorded. With a later one in the database, leave the
tables and the record alone and roll forward instead.

## What was verified here, and what needs prodbox

This repository has no self-hosted runner registered, prodbox is a
different machine, and there are no deploy secrets on this box, so the
tag-to-prodbox path cannot be exercised end to end from here. What was
actually run, with real tools, not a dry run standing in for one:

- **Workflow YAML**: validated with `actionlint` (downloaded for this
  session; not part of the toolchain otherwise). One finding, and only one:
  `label "prodbox" is unknown` on the deploy job's `runs-on`, which is
  exactly the missing self-hosted runner. No other findings, including
  actionlint's embedded shellcheck pass over every `run:` block.
- **Every shell script** (`scripts/deploy/*.sh`): `bash -n` and `shellcheck
-x` both clean.
- **Systemd units**: `systemd-analyze verify` clean on all three service
  templates and both timers (verified with stub executables standing in for
  paths that only exist once a release has actually been written on
  prodbox; the unit syntax itself, `OnFailure=`, `EnvironmentFile=`,
  templating, is what was being checked).
- **Release, rollback and pruning**: exercised twice. First hermetically
  (fake `docker`/`curl` on `PATH`, fake `releases/<sha>` directories) to
  drive `release.sh` through 7 releases including a deliberately
  stale-serving one, proving the auto-rollback path and that pruning keeps
  exactly 5 while never deleting whatever `current` points at even if it
  falls outside that window. Then again for real: `docker build -f
docker/Dockerfile` twice for two versions, a real `docker compose` stack
  brought up by `release.sh` on ports 59321/59322/5931 (not 5196), a second
  release proving the database containers' IDs are byte-identical
  before and after (only `web` gets recreated), and a third release that
  named a version/commit not actually baked into the image, reproducing
  SPEC.md's exact "a green curl has served a stale build" failure and
  watching `release.sh` roll the running stack back to the last good
  release by itself.
- **Health gate**: `health-gate.sh` run against a real container built from
  the real Dockerfile, on port 5931, both the passing case and the case
  where the served version does not match what was asked for.
- **Backups and restores**: `backup-postgres.sh` and `restore-postgres.sh
--rehearse` run against the real dev Postgres (34 tables at the time of
  this run), every table's row count compared and matched. The restore script's
  failure-detection paths were also
  exercised directly (a corrupted expected count, an aged-out backup file)
  and correctly reported failure rather than passing silently. **Issue #98,
  on prodbox itself:** the timers (`canonry-backup-postgres@
{prod,preview}.timer`) installed, enabled and confirmed armed in
  `systemctl list-timers`; a real backup taken for every stack/store pair,
  landing owned by `prod`, mode 700/600, with a `*-last-run.json` status
  file recording success; `OnFailure=` proved to actually alert by
  deliberately failing a unit and watching the journal entry land; and a
  full destructive restore rehearsal run for real on preview (see "The
  restore rehearsal, run for real on prodbox" above) rather than only the
  non-destructive scratch mode.
- **`verify-ci.sh`**: run against the real repository's GitHub API, both a
  commit with a real completed successful `CI` run (passed) and a
  commit that never had one (correctly refused), plus offline fixture
  cases for the "pick the most recent run" logic.

What genuinely cannot be proven from here, and what would prove it:

- **The self-hosted runner picking up the deploy job at all.** Missing:
  a runner registered on prodbox with the `prodbox` label. Proof: push a
  tag and watch the `deploy` job leave the queue instead of sitting on
  "Waiting for a runner". First command on prodbox: install the runner
  (`./config.sh --url https://github.com/fiorelorenzo/canonry --token
<registration token from Settings -> Actions -> Runners> --labels
prodbox`), then `./run.sh` or install it as a service.
- **GHCR pull actually working from prodbox's network.** Missing: prodbox's
  outbound access to `ghcr.io` and, if the package is private, a
  `docker login` credential for the runner. Proof: `docker pull
ghcr.io/fiorelorenzo/canonry-web@<digest>` succeeding on prodbox itself.
- **The shared secrets file existing and being correct.** Missing:
  `/opt/apps/canonry/prod/shared/secrets.env` has to be created by hand from
  `docker/deploy/secrets.env.example` (step 4 above); nothing in this repo
  can create it, since it is precisely the thing that must never be
  committed. Proof: `release.sh` refusing loudly ("secrets file not found")
  is the safe failure if this was skipped; the real proof is the health gate
  passing on a real tag push.
- **UFW / loopback-only binding actually holding on that specific box.**
  SPEC.md #12 calls out that publishing to `0.0.0.0` bypasses UFW on
  prodbox; every port in `docker/deploy/compose.deploy.yml` is bound to
  `127.0.0.1` the same way `docker/compose.yml` already is, but whether
  UFW itself is configured and enabled is a prodbox host setting, not
  something this repo controls. Proof: from a machine outside prodbox,
  connect to prodbox's public IP on the Postgres port and get a
  connection timeout, the same as any closed port, not a Postgres
  handshake.
- **A restore rehearsal on a schedule, not just once.** Issue #98 ran the
  destructive rehearsal for real, once, on preview (see above): a marker
  row survived a real drop-and-restore.
  What is not yet true is that this repeats itself: nothing re-runs the
  rehearsal periodically, so proving it works today says nothing about
  whether it still works after the schema or the backup
  scripts themselves change. Missing: a periodic job (a monthly systemd
  timer calling `restore-postgres.sh --rehearse`, as in "Restore rehearsal" above,
  on preview only) so the first time
  it runs after some future change is not the first time it has run since
  this one.
