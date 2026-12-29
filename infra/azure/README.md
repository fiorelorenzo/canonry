# Canonry on Azure

**Nothing here is applied: there is no Azure account and the platform does not exist yet.**

## What is declared

On the shared `rebase` platform (modules from `letsrebase/rebase`, pinned in `main.tf`), for the
app and the landing, each in production and preview: resource group, vault, identities, one
database (`canonry`, `canonry_preview`, `canonry_landing`, `canonry_landing_preview`; limits 8, 4,
5, 3) and, once `images` names an image, a Web App listening on 8080.

The app cannot run on two instances yet: its sign-in attempt limits, upload slots and in-process
timers live in one process, and the timers take no lock.

## What must change in the app first

- **Migrations.** Nothing runs them here (compose had a one-shot `migrate` service, and the
  database is private). Both images have to migrate at start.
- **Pool size.** The app opens up to 10 connections (`createDb`'s default) plus one for
  `/healthz`, the landing 5 plus one. No setting changes it, the limits are 8/4 and 5/3, and a
  deploy runs two copies for a while.
- **Client address.** App Service writes `X-Forwarded-For` as `address:port`; `attempt-limits.ts`
  takes it whole, so each connection gets its own allowance. Better Auth's limits need the same check.
- **Long requests** are cut at 230 seconds: check uploads of up to 100 MB on a slow line and
  the streamed answers.
- **Memory.** An upload reader may use 1 GiB and three run at once; a B2 plan leaves 2.4 GB to
  every app together.
- **Deploy.** `deploy.yml` ships to prodbox over a self-hosted runner. An Azure job (OIDC, push
  to the registry, set the container image, keep the version and `/healthz` gate) is not written.

## First apply

With `backend.hcl` from the platform's bootstrap and a `terraform.tfvars` holding
`subscription_id`, `registry_name` and `founders` (neither file is committed):

```sh
terraform init -backend-config=backend.hcl
terraform apply                      # ground, databases; no Web App without an image
terraform output db_create           # run each line in the maintenance shell
terraform output github_variables    # into the four GitHub Environments
```

The environments are `app-production`, `app-preview`, `landing-production` and `landing-preview`.
Any branch can name one, so restrict each to what releases it (production to its release tags,
preview to `main`) before putting variables in it: access to deploy is access to that
environment's secrets. Seed the vaults (below), push the images and add them to `images`. An
environment may pull and push only under `rebase-<product>-<environment>/`, its Web App's name, (`AZURE_IMAGE_PREFIX`), for
example `<registry>.azurecr.io/rebase-canonry-production/web` or
`rebase-canonry-site-preview/landing`. Apply
again.

To rotate a database password raise `password_version` in the module call, apply, run that
database's `db-create` again and refresh the references (`letsrebase/rebase`,
`infra/azure/README.md`, "Rotating a password").

## Seeding the vaults

`database-url` is written by Terraform: never copy the old `DATABASE_URL`. With
`secrets-from-env.sh` from `letsrebase/rebase/infra/azure/scripts`:

```sh
ssh prodbox cat /opt/apps/canonry/prod/shared/secrets.env | secrets-from-env.sh rebase-canonry-prod \
  AI_GATEWAY_API_KEY BETTER_AUTH_SECRET ELEVENLABS_API_KEY REPLICATE_API_TOKEN RESEND_API_KEY STAFF_EMAILS
# the same names from canonry/preview into rebase-canonry-prev, and:
ssh prodbox cat /opt/apps/canonry-landing/prod/shared/secrets.env | secrets-from-env.sh rebase-canonry-site-prod RESEND_API_KEY
```

A new secret (OAuth clients, `BYO_KEY_ENCRYPTION_KEY`, `LIVE_CHIPS`) is added to `main.tf` only
once production has it.

## The move

Preview first, then production, the landing before the app.

1. A day ahead, lower the DNS TTL; add each name's `asuid` TXT record (`terraform output names`),
   set `live` with `managed = false`, and upload the certificate in use so HTTPS works at the switch.
2. Put the site in `stopped` and apply (its app has been running since its image was added).
   Stop the service on prodbox (writes stop). Dump each database and restore it into an empty one. Copy the app's
   `/data/imports` and `/data/media` volume to `/home/imports` and `/home/media`, and rewrite
   the `/data/imports` prefix in the `artefact_path` column.
3. Take the site out of `stopped`, apply, check `/healthz`, then point DNS: `A` to `a` for `canonry.io`, `CNAME` to
   `cname` for `app.`, `preview.` and `landing-preview.`. DNS-only records.
4. Set `managed = true` and apply.

**Way back:** point DNS at prodbox and start its stack again; its volumes are untouched. Anything
written on Azure in between stays there, so decide before users are let in, or dump it back.
