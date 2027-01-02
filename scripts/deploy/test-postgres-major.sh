#!/usr/bin/env bash
# Tests the Postgres major guard (LOR-1223): release.sh and rollback.sh must refuse to start a
# Postgres image whose major differs from the one that initialised the stack's data volume,
# before the flip, before the crash marker and before any container is touched, and must say
# which volume, which two majors and what to do about it.
#
# The reason it exists: moving the repository to Postgres 18 changes the image every stack's
# next deploy would start, over volumes that hold Postgres 16 data. A server cannot open another
# major's data directory, so compose would replace the running database with one that
# crash-loops and only the health gate, a minute and a half later, would notice. The guard
# makes that a refused deploy instead, and a pin (POSTGRES_MAJOR in the stack's secrets file)
# lets a stack that has not been moved yet keep deploying meanwhile.
#
# The compose files are the repository's real ones, resolved by the real `docker compose config`
# (offline: it never asks a daemon), so what is proved is what a stack would get, including the
# default major and the pin. Everything that would need a daemon is a stub on PATH: `docker
# volume ls`, `docker run` (the PG_VERSION read) and `docker compose up`. curl is a stub too.
#
# Usage: scripts/deploy/test-postgres-major.sh
set -euo pipefail
real_script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "$real_script_dir/../.." && pwd)"

fail() {
	echo "FAIL: $*" >&2
	exit 1
}
pass() { echo "ok - $*"; }

real_docker="$(command -v docker || true)"
{ [ -n "$real_docker" ] && "$real_docker" compose version >/dev/null 2>&1; } \
	|| fail "needs the docker CLI with the compose plugin to resolve the compose files (it never contacts a daemon here)"
export REAL_DOCKER="$real_docker"

work="$(mktemp -d)"
trap 'chmod -R u+w "$work" 2>/dev/null; rm -rf "$work"' EXIT

# --- a throwaway git repo carrying the scripts under test ----------------------
repo="$work/repo"
mkdir -p "$repo/scripts/deploy"
git -C "$repo" init -q
git -C "$repo" config user.email test@example.com
git -C "$repo" config user.name "postgres major test"
commit() {
	printf '%s\n' "$1" >"$repo/MARKER"
	git -C "$repo" add MARKER
	git -C "$repo" commit -q -m "$1"
	git -C "$repo" rev-parse HEAD
}
cp "$real_script_dir/lib.sh" "$real_script_dir/release.sh" "$real_script_dir/rollback.sh" \
	"$real_script_dir/prune-releases.sh" "$repo/scripts/deploy/"
chmod +x "$repo/scripts/deploy/"*.sh
release="$repo/scripts/deploy/release.sh"
rollback="$repo/scripts/deploy/rollback.sh"

# --- stubs ---------------------------------------------------------------------
stub_bin="$work/bin"
mkdir -p "$stub_bin"
export FAKE_DOCKER_LOG="$work/docker.log"
: >"$FAKE_DOCKER_LOG"
cat >"$stub_bin/docker" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$FAKE_DOCKER_LOG"
# A real SIGKILL of the script under test, at exactly the point a runner dying mid-deploy
# would: after the flip, inside `compose up`.
if [ -n "${FAKE_KILL_PARENT:-}" ] && [[ " $* " == *" up "* ]]; then
	kill -9 "$PPID"
	sleep 1
fi
case "${1:-}" in
compose)
	case " $* " in
	*" config "*) exec "$REAL_DOCKER" "$@" ;;
	esac
	exit 0
	;;
volume)
	[ -z "${FAKE_VOLUMES_FAIL:-}" ] || exit 1
	for v in ${FAKE_VOLUMES:-}; do printf '%s\n' "$v"; done
	exit 0
	;;
run)
	[ -z "${FAKE_RUN_FAIL:-}" ] || {
		echo "docker: error during connect" >&2
		exit 125
	}
	[ -z "${FAKE_PG_VERSION:-}" ] || printf '%s\n' "$FAKE_PG_VERSION"
	exit 0
	;;
esac
exit 0
EOF
cat >"$stub_bin/curl" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
if [ -n "${FAKE_DOWN:-}" ]; then
	printf '{"status":"down"}\n'
	exit 0
fi
env_file="$FAKE_BASE/current/.env"
printf '{"status":"up","version":"%s","commit":"%s"}\n' \
	"$(grep -m1 '^APP_VERSION=' "$env_file" | cut -d= -f2-)" \
	"$(grep -m1 '^APP_COMMIT=' "$env_file" | cut -d= -f2-)"
EOF
chmod +x "$stub_bin/docker" "$stub_bin/curl"
export PATH="$stub_bin:$PATH"

# --- helpers -------------------------------------------------------------------
app="" base="" volume="" compose_src="" secrets_example="" stacks=0

# new_stack APP: a fresh stack directory whose secrets are the app's own committed template
# (so the template itself has to resolve), and no volume anywhere.
new_stack() {
	app="$1"
	stacks=$((stacks + 1))
	base="$work/stack$stacks"
	# releases/ exists on every stack that has ever deployed; a refused deploy on a brand-new one
	# may leave it behind, empty, which is not a change worth telling apart.
	mkdir -p "$base/shared" "$base/releases"
	case "$app" in
	web)
		compose_src="$repo_root/docker/deploy/compose.deploy.yml"
		secrets_example="$repo_root/docker/deploy/secrets.env.example"
		volume="canonry-test_pgdata"
		;;
	landing)
		compose_src="$repo_root/apps/landing/docker/deploy/compose.deploy.yml"
		secrets_example="$repo_root/apps/landing/docker/deploy/secrets.env.example"
		volume="canonry-landing-test_pgdata"
		;;
	esac
	cp "$secrets_example" "$base/shared/secrets.env"
	export FAKE_BASE="$base"
	unset FAKE_VOLUMES FAKE_PG_VERSION FAKE_RUN_FAIL FAKE_VOLUMES_FAIL FAKE_DOWN FAKE_KILL_PARENT
}

deploy() {
	local sha="$1"
	shift
	[ "$app" != web ] || set -- --sound-image "fake/sound:$sha" "$@"
	"$release" --stack test --base "$base" --app "$app" --sha "$sha" --version "v-$sha" \
		--image "fake/$app:$sha" --compose-src "$compose_src" --port 19999 --timeout 3 \
		--interval 1 --keep 9 --deployed-by test "$@"
}

# state: everything a refused deploy must leave exactly as it found it
state() {
	find "$base" | sort
	[ ! -f "$base/DEPLOYED.json" ] || cat "$base/DEPLOYED.json"
	readlink "$base/current" 2>/dev/null || true
}
ups() { grep -c ' up ' "$FAKE_DOCKER_LOG" || true; }

# refused SHA LOGFILE: deploys SHA expecting a refusal that touches nothing
refused() {
	local sha="$1" log="$2" before_state before_ups
	before_state="$(state)"
	before_ups="$(ups)"
	if deploy "$sha" >"$log" 2>&1; then
		fail "deploying $sha was expected to be refused: $(cat "$log")"
	fi
	grep -q 'REFUSING' "$log" || fail "no REFUSING line in: $(cat "$log")"
	[ "$(state)" = "$before_state" ] || fail "a refused deploy changed the stack: $(diff <(printf '%s' "$before_state") <(state) || true)"
	[ "$(ups)" = "$before_ups" ] || fail "compose up ran for a refused deploy"
	[ ! -e "$base/releases/$sha" ] || fail "a refused deploy left releases/$sha behind"
	[ ! -e "$base/DEPLOYING.json" ] || fail "a refused deploy left a crash marker"
}

for app_name in web landing; do
	# The web app's Postgres carries pgvector (LOR-1766); the landing's has no vectors.
	image=pgvector/pgvector:pg suffix=-trixie
	[ "$app_name" = landing ] && image=postgres: suffix=
	# --- 1. a stack with no volume yet deploys at the default major -------------
	new_stack "$app_name"
	sha1=$(commit "$app_name-1")
	deploy "$sha1" >"$work/fresh.log" 2>&1 || fail "$app: a fresh stack was refused: $(cat "$work/fresh.log")"
	grep -q "$volume does not exist yet: a fresh PostgreSQL 18 cluster" "$work/fresh.log" \
		|| fail "$app: the log does not say a fresh PostgreSQL 18 cluster is created: $(cat "$work/fresh.log")"
	! grep -q '^POSTGRES_MAJOR=' "$base/current/.env" || fail "$app: a template-based stack carries a pinned major"
	pass "$app: a stack with no volume deploys, and the default major is 18"

	# --- 2. a volume on the same major deploys ----------------------------------
	export FAKE_VOLUMES="$volume" FAKE_PG_VERSION=18
	sha2=$(commit "$app_name-2")
	deploy "$sha2" >"$work/same.log" 2>&1 || fail "$app: a matching volume was refused: $(cat "$work/same.log")"
	grep -q "$volume holds PostgreSQL 18, the major of ${image}18$suffix" "$work/same.log" \
		|| fail "$app: no confirmation of the match in: $(cat "$work/same.log")"
	grep -q -- "run --rm --entrypoint sh -v $volume:/pgvol:ro ${image}18$suffix " "$FAKE_DOCKER_LOG" \
		|| fail "$app: PG_VERSION was not read from the stack's own volume with the release's own image: $(cat "$FAKE_DOCKER_LOG")"
	pass "$app: a volume on the same major deploys, read from the project's own volume"

	# --- 3. a volume on an older major is refused before anything is touched ----
	export FAKE_PG_VERSION=16
	sha3=$(commit "$app_name-3")
	refused "$sha3" "$work/older.log"
	for want in "$volume" "PostgreSQL 16 cluster" "PostgreSQL 18 server cannot open it" "POSTGRES_MAJOR=16" "docs/deploy.md" "stack test is untouched"; do
		grep -qF -- "$want" "$work/older.log" || fail "$app: the refusal does not say '$want': $(cat "$work/older.log")"
	done
	pass "$app: a volume on Postgres 16 is refused, naming the volume, both majors and the way out, with nothing touched"

	# --- 4. the refused sha deploys once the stack is on the new major ----------
	export FAKE_PG_VERSION=18
	deploy "$sha3" >"$work/retry.log" 2>&1 || fail "$app: the refused sha could not be deployed afterwards: $(cat "$work/retry.log")"
	[ "$(jq -r .release "$base/DEPLOYED.json")" = "$sha3" ] || fail "$app: DEPLOYED.json is not at $sha3"
	pass "$app: the refused sha deploys as soon as the volume is on the new major"

	# --- 5. a stack pinned to its volume's major keeps deploying ----------------
	new_stack "$app_name"
	printf 'POSTGRES_MAJOR=16\n' >>"$base/shared/secrets.env"
	export FAKE_VOLUMES="$volume" FAKE_PG_VERSION=16
	sha4=$(commit "$app_name-4")
	deploy "$sha4" >"$work/pinned.log" 2>&1 || fail "$app: a pinned stack on a matching volume was refused: $(cat "$work/pinned.log")"
	grep -q -- "$volume:/pgvol:ro ${image}16$suffix " "$FAKE_DOCKER_LOG" || fail "$app: the pin did not select ${image}16$suffix"
	grep -q '^POSTGRES_MAJOR=16$' "$base/current/.env" || fail "$app: the pin did not reach the release's .env"
	pass "$app: POSTGRES_MAJOR=16 keeps a Postgres 16 stack on ${image}16$suffix and deploying"

	# --- 6. a pin the volume does not match is refused, in either direction -----
	new_stack "$app_name"
	printf 'POSTGRES_MAJOR=17\n' >>"$base/shared/secrets.env"
	export FAKE_VOLUMES="$volume" FAKE_PG_VERSION=18
	sha5=$(commit "$app_name-5")
	refused "$sha5" "$work/backwards.log"
	grep -qF -- "PostgreSQL 18 cluster, and a PostgreSQL 17 server cannot open it" "$work/backwards.log" \
		|| fail "$app: a pin below the volume's major was not refused for that reason: $(cat "$work/backwards.log")"
	pass "$app: a pin that is behind the volume is refused as well"

	# --- 7. an existing volume with no cluster in it yet is fresh ---------------
	new_stack "$app_name"
	export FAKE_VOLUMES="$volume"
	sha6=$(commit "$app_name-6")
	deploy "$sha6" >"$work/empty.log" 2>&1 || fail "$app: an empty volume was refused: $(cat "$work/empty.log")"
	grep -q "$volume is empty: a fresh PostgreSQL 18 cluster" "$work/empty.log" || fail "$app: an empty volume is not reported as such: $(cat "$work/empty.log")"
	pass "$app: an empty volume is initialised at the image's major"

	# --- 8. when docker cannot be asked the answer is no ------------------------
	new_stack "$app_name"
	export FAKE_VOLUMES="$volume" FAKE_PG_VERSION=18 FAKE_RUN_FAIL=1
	sha7=$(commit "$app_name-7")
	refused "$sha7" "$work/runfail.log"
	grep -q 'could not read PG_VERSION' "$work/runfail.log" || fail "$app: wrong reason for a failed read: $(cat "$work/runfail.log")"
	unset FAKE_RUN_FAIL
	export FAKE_VOLUMES_FAIL=1
	refused "$sha7" "$work/lsfail.log"
	grep -q 'could not list docker volumes' "$work/lsfail.log" || fail "$app: wrong reason for a failed listing: $(cat "$work/lsfail.log")"
	pass "$app: a guard that cannot read the volume refuses instead of passing"

	# --- 9. a rollback never crosses a major ------------------------------------
	new_stack "$app_name"
	printf 'POSTGRES_MAJOR=16\n' >>"$base/shared/secrets.env"
	export FAKE_VOLUMES="$volume" FAKE_PG_VERSION=16
	old=$(commit "$app_name-old")
	deploy "$old" >"$work/old.log" 2>&1 || fail "$app: the pinned release failed: $(cat "$work/old.log")"
	# The move: the volume now holds 18, and the pin is gone from the secrets file.
	export FAKE_PG_VERSION=18
	sed -i '/^POSTGRES_MAJOR=/d' "$base/shared/secrets.env"
	moved=$(commit "$app_name-moved")
	deploy "$moved" >"$work/moved.log" 2>&1 || fail "$app: the first release on the moved stack failed: $(cat "$work/moved.log")"
	after=$(commit "$app_name-after")
	deploy "$after" >"$work/after.log" 2>&1 || fail "$app: a second release on the moved stack failed: $(cat "$work/after.log")"
	before_state="$(state)"
	before_ups="$(ups)"
	if "$rollback" --stack test --base "$base" --app "$app" --to "$old" --port 19999 --timeout 3 --interval 1 >"$work/rb-refused.log" 2>&1; then
		fail "$app: a rollback onto a Postgres 16 release over Postgres 18 data was not refused: $(cat "$work/rb-refused.log")"
	fi
	grep -q 'REFUSING' "$work/rb-refused.log" || fail "$app: the rollback refusal has no reason: $(cat "$work/rb-refused.log")"
	grep -q "never changes a database's major" "$work/rb-refused.log" || fail "$app: the rollback refusal does not say why: $(cat "$work/rb-refused.log")"
	[ "$(state)" = "$before_state" ] || fail "$app: a refused rollback changed the stack"
	[ "$(ups)" = "$before_ups" ] || fail "$app: a refused rollback ran compose up"
	[ ! -e "$base/DEPLOYING.json" ] || fail "$app: a refused rollback left a crash marker"
	# ...while a rollback inside the new major is untouched by it.
	"$rollback" --stack test --base "$base" --app "$app" --to "$moved" --port 19999 --timeout 3 --interval 1 >"$work/rb-ok.log" 2>&1 \
		|| fail "$app: a rollback inside one major was refused: $(cat "$work/rb-ok.log")"
	[ "$(jq -r .release "$base/DEPLOYED.json")" = "$moved" ] || fail "$app: the rollback did not land on $moved"
	pass "$app: a rollback onto the other side of a move is refused, one inside the same major is not"

	# --- 9b. a failed gate does not roll back across a major -------------------
	# The release that went wrong is on the new major, the one before it is not, and the old
	# image would take the new data's database down: the stack stays on the release that failed.
	new_stack "$app_name"
	printf 'POSTGRES_MAJOR=16\n' >>"$base/shared/secrets.env"
	export FAKE_VOLUMES="$volume" FAKE_PG_VERSION=16
	old=$(commit "$app_name-gate-old")
	deploy "$old" >"$work/gate-old.log" 2>&1 || fail "$app: the pinned release failed: $(cat "$work/gate-old.log")"
	export FAKE_PG_VERSION=18
	sed -i '/^POSTGRES_MAJOR=/d' "$base/shared/secrets.env"
	bad=$(commit "$app_name-gate-bad")
	before_ups="$(ups)"
	if FAKE_DOWN=1 deploy "$bad" >"$work/gate-bad.log" 2>&1; then
		fail "$app: a release whose gate fails was reported as deployed: $(cat "$work/gate-bad.log")"
	fi
	[ "$(($(ups) - before_ups))" = 1 ] || fail "$app: compose up ran $(($(ups) - before_ups)) times, expected the one forward attempt and no rollback"
	grep -q "CRITICAL: release $bad failed the health gate and $old cannot be put back" "$work/gate-bad.log" \
		|| fail "$app: the failed gate did not say it could not roll back: $(cat "$work/gate-bad.log")"
	[ "$(readlink "$base/current")" = "releases/$bad" ] || fail "$app: current was flipped away from the release that failed"
	{ [ "$(jq -r .release "$base/DEPLOYED.json")" = "$bad" ] && [ "$(jq -r .status "$base/DEPLOYED.json")" = unhealthy ] \
		&& [ "$(jq -r .previous_release "$base/DEPLOYED.json")" = "$old" ]; } || fail "$app: DEPLOYED.json does not describe what is serving: $(cat "$base/DEPLOYED.json")"
	[ ! -e "$base/DEPLOYING.json" ] || fail "$app: the marker outlived a resolved gate"
	deploy "$(commit "$app_name-gate-fixed")" >"$work/gate-fixed.log" 2>&1 || fail "$app: the stack could not go forward after it: $(cat "$work/gate-fixed.log")"
	pass "$app: a failed gate on the new major stays put instead of rolling back across it, and the next release goes forward"

	# --- 9c. crash recovery does not put back a release from before a move -------
	new_stack "$app_name"
	printf 'POSTGRES_MAJOR=16\n' >>"$base/shared/secrets.env"
	export FAKE_VOLUMES="$volume" FAKE_PG_VERSION=16
	old=$(commit "$app_name-crash-old")
	deploy "$old" >"$work/crash-old.log" 2>&1 || fail "$app: the pinned release failed: $(cat "$work/crash-old.log")"
	export FAKE_PG_VERSION=18
	sed -i '/^POSTGRES_MAJOR=/d' "$base/shared/secrets.env"
	killed=$(commit "$app_name-crash-killed")
	rc=0
	FAKE_KILL_PARENT=1 deploy "$killed" >"$work/crash-kill.log" 2>&1 || rc=$?
	[ "$rc" -eq 137 ] || fail "$app: the release was expected to die by SIGKILL, got $rc"
	[ -f "$base/DEPLOYING.json" ] || fail "$app: the kill left no marker"
	before_state="$(state)"
	before_ups="$(ups)"
	if deploy "$(commit "$app_name-crash-next")" >"$work/crash-next.log" 2>&1; then
		fail "$app: recovery put a Postgres 16 release back over Postgres 18 data: $(cat "$work/crash-next.log")"
	fi
	grep -q "cannot be put back" "$work/crash-next.log" || fail "$app: recovery refused without saying why: $(cat "$work/crash-next.log")"
	[ "$(state)" = "$before_state" ] || fail "$app: a refused recovery changed the stack"
	[ "$(ups)" = "$before_ups" ] || fail "$app: a refused recovery ran compose up"
	[ -f "$base/DEPLOYING.json" ] || fail "$app: a refused recovery cleared the marker"
	pass "$app: crash recovery refuses to put a release back across a major, and keeps the marker"

	# --- 10. the compose file and the template agree on how the volume is laid out
	cfg="$work/$app_name-config.json"
	WEB_IMAGE=x SOUND_IMAGE=x LANDING_IMAGE=x "$real_docker" compose --project-name canonry-test --env-file "$secrets_example" \
		-f "$compose_src" config --format json >"$cfg" 2>/dev/null
	[ "$(jq -r '.services.postgres.image' "$cfg")" = "${image}18$suffix" ] || fail "$app: the committed compose and template do not resolve to ${image}18$suffix"
	[ "$(jq -r '.services.postgres.environment.PGDATA' "$cfg")" = "$(jq -r '.services.postgres.volumes[] | select(.type == "volume") | .target' "$cfg")" ] \
		|| fail "$app: PGDATA is not the path the data volume is mounted at, so the guard would read the wrong place"
	pass "$app: the committed compose resolves to ${image}18$suffix with PGDATA at its volume's mount"
done

# --- 11. an image that names no major cannot be compared, so it is refused --------
new_stack web
compose_src="$work/latest.yml"
cat >"$compose_src" <<'EOF'
services:
  postgres:
    image: postgres:latest
    volumes:
      - pgdata:/var/lib/postgresql/data
volumes:
  pgdata:
EOF
sha8=$(commit unversioned)
refused "$sha8" "$work/latest.log"
grep -q "does not name a major" "$work/latest.log" || fail "an unversioned image was refused for the wrong reason: $(cat "$work/latest.log")"
pass "postgres:latest is refused, because there is no major to compare"

# --- 12. a release with no Postgres is none of the guard's business -----------------
printf 'services: {}\n' >"$compose_src"
before_ls="$(grep -c ' volume ' "$FAKE_DOCKER_LOG" || true)"
sha9=$(commit nopostgres)
deploy "$sha9" >"$work/none.log" 2>&1 || fail "a release with no postgres service was refused: $(cat "$work/none.log")"
[ "$(grep -c ' volume ' "$FAKE_DOCKER_LOG" || true)" = "$before_ls" ] || fail "the guard looked at volumes for a release with no postgres service"
pass "a compose file with no postgres service passes without looking at any volume"

echo "all postgres-major tests passed"
