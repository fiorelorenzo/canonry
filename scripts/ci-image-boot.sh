#!/usr/bin/env bash
# Builds the runtime image, boots it against a real Postgres, and proves it serves before
# anything is allowed to call this a passing build. Extracted from ci.yml's own docker-boot
# job (issue #115, SPEC.md #12) so the exact same script runs there and under `preflight`:
# two copies of this logic drifting apart is how a check ends up green in one place and
# meaningless in the other.
#
# Needs a reachable, empty Postgres server with pgvector (migrated below) on
# $PGHOST:$PGPORT, and docker.
#
# Usage: scripts/ci-image-boot.sh
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "$here/.." && pwd)"
cd "$repo_root"

PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-canonry}"
PGPASSWORD="${PGPASSWORD:-canonry}"
PGDATABASE="${PGDATABASE:-canonry}"
WEB_PORT="${WEB_PORT:-5196}"
CONTAINER_NAME="${CONTAINER_NAME:-canonry-web-boot-check}"

version="0.0.0-ci.$(git rev-parse --short HEAD)"
commit="$(git rev-parse HEAD)"

echo "building canonry-web:ci ($version, $commit)"
docker build -f docker/Dockerfile \
	--build-arg APP_VERSION="$version" \
	--build-arg APP_COMMIT="$commit" \
	-t canonry-web:ci .

# The image boots a canon-save worker (issue #115), which queries `canon_save_job` on its
# first poll, so this check needs a migrated database rather than an empty one. It is migrated
# with the image's own entrypoint, the command docker/deploy/compose.deploy.yml's `migrate` runs: applied with
# psql, as it was, an image whose migrator could not start passed here and failed its deploy.
echo "migrating $PGDATABASE@$PGHOST:$PGPORT with the image"
docker run --rm --network host \
	-e DATABASE_URL="postgres://$PGUSER:$PGPASSWORD@$PGHOST:$PGPORT/$PGDATABASE" \
	canonry-web:ci node migrate/dist/migrate.js

# --network host: the simplest way for the freshly built container to reach Postgres, which
# GitHub-hosted runners publish to the runner's own loopback interface, not a shared docker
# network, and which a local run reaches on loopback too.
# BETTER_AUTH_SECRET is required because the app refuses to boot without one rather than
# falling back to Better Auth's insecure default (issue #86). The value here is throwaway and
# signs nothing that outlives this run: the point is that the image starts and serves the
# version it was built with, not that anybody can sign in. ORIGIN matters for the same reason
# it matters in production: adapter-node only ever sees plain HTTP from a proxy, so a missing
# ORIGIN answers 403 to every form POST while the build stays green. RESEND_API_KEY and
# MAIL_FROM are throwaway values that never send anything (no route exercised below sends a
# mail): they are here so the /healthz check below can see the image report a configured mail
# transport, which is what the prodbox health gate refuses a release for (#277).
# LOR-1388: the same image without ORIGIN has to exit non-zero and say why. `timeout` is what
# ends the check if it serves instead.
echo "booting without ORIGIN"
if refused=$(timeout 60 docker run --rm --name "$CONTAINER_NAME-no-origin" --network host \
	-e DATABASE_URL="postgres://$PGUSER:$PGPASSWORD@$PGHOST:$PGPORT/$PGDATABASE" \
	-e BETTER_AUTH_SECRET=ci-boot-check-secret-not-used-for-anything \
	-e PORT="$WEB_PORT" \
	canonry-web:ci 2>&1) || ! grep -q 'ORIGIN is not set' <<<"$refused"; then
	docker rm -f "$CONTAINER_NAME-no-origin" >/dev/null 2>&1 || true
	echo "::error::a production container without ORIGIN did not refuse to start"
	printf '%s\n' "$refused"
	exit 1
fi

docker run -d --name "$CONTAINER_NAME" \
	--network host \
	-e DATABASE_URL="postgres://$PGUSER:$PGPASSWORD@$PGHOST:$PGPORT/$PGDATABASE" \
	-e ORIGIN="http://127.0.0.1:$WEB_PORT" \
	-e BETTER_AUTH_SECRET=ci-boot-check-secret-not-used-for-anything \
	-e IMPORT_ROOT=/data/imports \
	-e RESEND_API_KEY=re_ci_boot_check_never_sends \
	-e 'MAIL_FROM=Canonry CI <noreply@canonry.invalid>' \
	-e PORT="$WEB_PORT" \
	canonry-web:ci

cleanup() {
	docker logs "$CONTAINER_NAME" > /tmp/ci-image-boot-container.log 2>&1 || true
	docker rm -f "$CONTAINER_NAME" > /dev/null 2>&1 || true
}
trap cleanup EXIT

# SPEC.md #12: a green curl has served a stale build on this box before. Comparing the served
# version against the version this exact build was tagged with is the check that catches that.
echo "waiting for /healthz on :$WEB_PORT"
body=""
for _ in $(seq 1 30); do
	if body=$(curl -sf "http://127.0.0.1:$WEB_PORT/healthz"); then
		break
	fi
	sleep 1
done
if [ -z "$body" ]; then
	echo "::error::web container never answered /healthz"
	exit 1
fi
echo "$body" | jq .

served_version=$(echo "$body" | jq -r '.version')
served_db=$(echo "$body" | jq -r '.db')
served_mail=$(echo "$body" | jq -r '.mail')

if [ "$served_version" != "$version" ]; then
	echo "::error::served version '$served_version' does not match the built artefact '$version' -- stale image"
	exit 1
fi
if [ "$served_db" != "true" ]; then
	echo "::error::/healthz reports db=false while booted against a healthy Postgres"
	exit 1
fi
if [ "$served_mail" != "true" ]; then
	echo "::error::/healthz reports mail=$served_mail while booted with RESEND_API_KEY and MAIL_FROM set"
	exit 1
fi

# /healthz alone proves the process booted, not that the app can render anything: it touches
# no route module, so a page whose server module crashes on import stays invisible. That is
# not hypothetical. `pdfjs-dist` loads browser globals at module top level, so every route
# that transitively imported the import engine answered 500 in production while this job
# stayed green. One request per surface closes that hole for a couple of seconds of CI.
#
# `/u/new` and `/u/valdoria-reach` sat in this list until #251 and checked nothing: that
# namespace is `/w/` (decision J1), so both were 404 on every run whatever the route modules
# did. The two `/p/` paths are the published players' wiki (#251), the one surface here a
# signed-out stranger is actually meant to read, and this empty database has no world in it,
# so what they prove is that those route modules import and render rather than that the world
# exists.
echo "sweeping real surfaces"
fail=0
for path in / /auth/sign-in /auth/sign-up /privacy /docs /docs/import /onboarding /w/valdoria-reach /p/valdoria-reach /p/valdoria-reach/aldric-vane; do
	code=$(curl -s -o /tmp/ci-image-boot-body.html -w '%{http_code}' "http://127.0.0.1:$WEB_PORT$path")
	printf '%-34s %s\n' "$path" "$code"
	# 2xx, a redirect to sign-in, or an honest 404 for a universe this empty database does
	# not have are all fine. A 5xx never is.
	case "$code" in
	5*)
		echo "::error::$path answered $code"
		head -c 400 /tmp/ci-image-boot-body.html
		fail=1
		;;
	esac
done
if [ "$fail" -ne 0 ]; then
	exit 1
fi

# LOR-1702: the image raises adapter-node's one body limit for uploads, and hooks.server.ts
# holds every other route to 512 KB. Only the built image shows both at once.
echo "checking request body limits"
base="http://127.0.0.1:$WEB_PORT"
head -c $((600 * 1024)) /dev/zero >/tmp/ci-image-boot-large

# expect_status <status> <what> <curl arguments...>
expect_status() {
	local want="$1" what="$2" got
	shift 2
	got=$(curl -s -o /tmp/ci-image-boot-body.html -w '%{http_code}' -H "Origin: $base" "$@")
	printf '%-62s %s\n' "$what" "$got"
	if [ "$got" != "$want" ]; then
		echo "::error::$what answered $got, expected $want"
		head -c 400 /tmp/ci-image-boot-body.html
		exit 1
	fi
}

large=(-F 'file=@/tmp/ci-image-boot-large')
upload="$base/onboarding?universe=no-such-world&/upload"
expect_status 413 "signed out, 600 KB to an ordinary route" "${large[@]}" "$base/auth/sign-in"
expect_status 413 "signed out, 600 KB with no Content-Length" \
	-H 'Transfer-Encoding: chunked' "${large[@]}" "$base/auth/sign-in"
expect_status 413 "signed out, 600 KB to an upload route" "${large[@]}" "$upload"

expect_status 200 "signing up" -c /tmp/ci-image-boot-cookies -H 'content-type: application/json' \
	-d '{"name":"CI","email":"ci@canonry.invalid","password":"ci-boot-check-password"}' \
	"$base/api/auth/sign-up/email"
signed_in=(-b /tmp/ci-image-boot-cookies)
expect_status 413 "signed in, 600 KB to an ordinary route" \
	"${signed_in[@]}" "${large[@]}" "$base/settings/account"
# Refused by size it would answer 413: a 404 means the guard let 600 KB through to the action.
expect_status 404 "signed in, 600 KB to an upload route" "${signed_in[@]}" "${large[@]}" "$upload"

# LOR-2257: the 404 of a world is rendered for another address than the one asked for, and must
# still find its stylesheet. Somebody signed out is sent to sign-in instead.
echo "checking error pages and the signed-out redirect"
expect_status 303 "signed out, opening a world" -H 'accept: text/html' "$base/w/no-such-world"
missing="$base/w/no-such-world/e/nobody"
expect_status 404 "signed in, a world that does not exist" "${signed_in[@]}" -H 'accept: text/html' "$missing"
sheet=$(grep -o 'href="[^"]*\.css"' /tmp/ci-image-boot-body.html | head -1 | cut -d'"' -f2)
sheet=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.urljoin(*sys.argv[1:]))' "$missing" "$sheet")
expect_status 200 "its stylesheet" "$sheet"

# LOR-1983: uploads are read in a process of their own, whose script and whose pdf.js only the
# image shows. An archive of a PDF and a note reads as two documents only if both were read.
echo "reading an upload"
python3 - /tmp/ci-image-boot-upload.zip <<'PY'
import sys, zipfile

pdf = b"""%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 48>>stream
BT /F1 12 Tf 20 100 Td (A town by the sea) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF
"""
with zipfile.ZipFile(sys.argv[1], "w") as archive:
    archive.writestr("map.pdf", pdf)
    archive.writestr("town.md", "# A town\n")
PY
answer=$(curl -s "${signed_in[@]}" -H "Origin: $base" -H 'accept: application/json' \
	-H 'x-sveltekit-action: true' -F 'file=@/tmp/ci-image-boot-upload.zip;filename=export.zip' \
	"$base/onboarding?/upload")
documents=$(jq -r 'select(.type == "success") | (.data | fromjson) as $d | $d[$d[0].documentCount]' <<<"$answer")
printf '%-62s %s\n' "a zip of a PDF and a note, documents read" "$documents"
if [ "$documents" != "2" ]; then
	echo "::error::the image did not read an upload: ${answer:0:400}"
	docker logs "$CONTAINER_NAME" 2>&1 | tail -20
	exit 1
fi

# A route can answer 500 from a caught error, and it can also log an uncaught rejection while
# answering 200 from a fallback. Both matter, so the log is checked separately from the status
# codes above.
if docker logs "$CONTAINER_NAME" 2>&1 | grep -nE 'ReferenceError|TypeError: Cannot|UnhandledPromiseRejection|Cannot find module'; then
	echo "::error::the container logged an unhandled error while serving those routes"
	exit 1
fi

echo "image boots, serves its own version, and every real surface renders"
