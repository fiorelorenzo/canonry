#!/usr/bin/env bash
# Tests the supersede gate (issue #228) and the health gate's mail check
# (issue #277): release.sh must refuse to deploy a commit that is an ancestor
# of the release already live for a stack, stop successfully rather than
# fail, leave current/DEPLOYED.json/releases untouched, stay out of the way
# of a normal forward deploy, a redeploy of the sha already live and a
# rollback, and roll a release back when /healthz reports that it has no mail
# transport configured.
#
# This is the first test in scripts/deploy/. There was no harness here
# before (see docs/deploy.md's "What was verified here" section -- release,
# rollback and pruning were previously exercised by hand, not from a
# committed script), so this is deliberately plain bash rather than a new
# test framework dependency, matching the style of every other script in
# this directory.
#
# Builds a throwaway git repository with a linear three-commit history
# (old -> live -> new) and a throwaway stack directory standing in for
# /opt/apps/canonry/<stack>, then drives the real release.sh and
# rollback.sh against them with docker and curl stubbed out on PATH, so the
# whole thing runs without a real container, a real network call or a real
# stack. Also exercises is_superseded_deploy directly, since that is the
# decision the rest of this proves release.sh actually acts on.
#
# Usage: scripts/deploy/test-release-supersede.sh
set -euo pipefail
real_script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

fail() {
	echo "FAIL: $*" >&2
	exit 1
}

pass() {
	echo "ok - $*"
}

work="$(mktemp -d)"
# release.sh locks each release directory read-only (lock_release in
# lib.sh), so a plain rm -rf cannot unlink files inside it -- chmod them
# writable again first, the same thing prune-releases.sh does per release.
trap 'chmod -R u+w "$work" 2>/dev/null; rm -rf "$work"' EXIT

# --- a throwaway git repo with a linear old -> live -> new history --------
repo="$work/repo"
mkdir -p "$repo"
git -C "$repo" init -q
git -C "$repo" config user.email test@example.com
git -C "$repo" config user.name "release.sh test"

commit() {
	printf '%s\n' "$1" >"$repo/MARKER"
	git -C "$repo" add MARKER
	git -C "$repo" commit -q -m "$1"
	git -C "$repo" rev-parse HEAD
}

sha_old=$(commit old)
sha_live=$(commit live)
sha_new=$(commit new)
# Two more, for the mail cases: every deploy needs its own sha, since
# redeploying one that already has a release directory hits the
# immutable-release guard (case 4).
sha_mailless=$(commit mailless)
sha_mailok=$(commit mailok)

# The scripts under test have to physically live inside this repo's working
# tree: release.sh resolves its own directory from $BASH_SOURCE and runs
# `git merge-base` from there, so it is not enough for the commits above to
# exist somewhere else on disk -- they have to be reachable from wherever
# release.sh itself sits.
mkdir -p "$repo/scripts/deploy"
cp "$real_script_dir/lib.sh" "$real_script_dir/release.sh" "$real_script_dir/rollback.sh" \
	"$real_script_dir/prune-releases.sh" "$repo/scripts/deploy/"
chmod +x "$repo/scripts/deploy/"*.sh

# --- fake docker and curl on PATH ------------------------------------------
# docker: records every invocation so the "touches nothing" case below can
# prove compose was never run, and otherwise always succeeds -- no
# container is ever actually started.
# curl: answers /healthz by reading whatever release `current` points at
# right now, so it always matches what release.sh/rollback.sh just flipped
# to without the test having to track expected values per call.
stub_bin="$work/bin"
mkdir -p "$stub_bin"
docker_log="$work/docker.log"

cat >"$stub_bin/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
if [ -n "${FAKE_DOCKER_LOG:-}" ]; then
	printf '%s\n' "$*" >>"$FAKE_DOCKER_LOG"
fi
exit 0
EOF

# `mail` is emitted only when FAKE_MAIL is set, so every case below that
# leaves it unset also stands in for a release built before /healthz reported
# the field at all, which a rollback still has to be able to gate on.
cat >"$stub_bin/curl" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
env_file="$FAKE_BASE/current/.env"
version=$(grep -m1 '^APP_VERSION=' "$env_file" | cut -d= -f2-)
commit=$(grep -m1 '^APP_COMMIT=' "$env_file" | cut -d= -f2-)
if [ -n "${FAKE_MAIL:-}" ]; then
	printf '{"status":"up","version":"%s","commit":"%s","mail":%s}\n' "$version" "$commit" "$FAKE_MAIL"
else
	printf '{"status":"up","version":"%s","commit":"%s"}\n' "$version" "$commit"
fi
EOF

chmod +x "$stub_bin/docker" "$stub_bin/curl"
export PATH="$stub_bin:$PATH"
export FAKE_DOCKER_LOG="$docker_log"

# --- a throwaway stack directory and secrets file --------------------------
stack_base="$work/base"
mkdir -p "$stack_base/shared"
export FAKE_BASE="$stack_base"
printf 'DATABASE_URL=postgres://canonry:canonry@localhost:5432/canonry\nORIGIN=https://canonry.test\n' >"$stack_base/shared/secrets.env"

compose_src="$work/compose.yml"
printf 'services: {}\n' >"$compose_src"

release="$repo/scripts/deploy/release.sh"
rollback="$repo/scripts/deploy/rollback.sh"

deploy() {
	sha="$1"
	version="$2"
	"$release" --stack test --base "$stack_base" --sha "$sha" --version "$version" \
		--image "fake/canonry-web:$version" --compose-src "$compose_src" \
		--secrets-file "$stack_base/shared/secrets.env" --port 19999 --timeout 5 \
		--interval 1 --keep 5 --deployed-by test-harness
}

current_target() {
	readlink "$stack_base/current"
}

deployed_field() {
	jq -r ".$1" "$stack_base/DEPLOYED.json"
}

# --- unit test the decision function directly ------------------------------
(
	cd "$repo/scripts/deploy"
	# shellcheck source=./lib.sh
	. ./lib.sh

	is_superseded_deploy "$sha_new" "$sha_live" && rc=0 || rc=$?
	[ "$rc" -eq 1 ] || fail "is_superseded_deploy: a forward sha was reported as superseded"

	is_superseded_deploy "$sha_old" "$sha_new" && rc=0 || rc=$?
	[ "$rc" -eq 0 ] || fail "is_superseded_deploy: an ancestor sha was not reported as superseded"

	is_superseded_deploy "$sha_new" "$sha_new" && rc=0 || rc=$?
	[ "$rc" -eq 1 ] || fail "is_superseded_deploy: a commit was reported as superseded by itself"

	is_superseded_deploy "$sha_new" "" && rc=0 || rc=$?
	[ "$rc" -eq 1 ] || fail "is_superseded_deploy: an empty live commit was treated as superseding"

	# A live commit that exists nowhere (squash-merged branch tip) is a forward deploy.
	ghost=0123456789abcdef0123456789abcdef01234567
	git remote add origin "file://$repo" 2>/dev/null || true
	is_superseded_deploy "$sha_new" "$ghost" >/dev/null 2>&1 && rc=0 || rc=$?
	[ "$rc" -eq 1 ] || fail "is_superseded_deploy: a live commit missing from a complete repo did not allow the deploy"
)
# A fetch failing for another reason (unreachable origin) must die, not deploy.
(
	cd "$repo/scripts/deploy"
	git remote set-url origin "file://$work/no-such-remote"
	# shellcheck source=./lib.sh
	. ./lib.sh
	out=$( ( is_superseded_deploy "$sha_new" 0123456789abcdef0123456789abcdef01234567 ) 2>&1 ) && fail "is_superseded_deploy: an unreachable origin allowed the deploy"
	case "$out" in *"could not fetch"*) ;; *) fail "is_superseded_deploy: unexpected fetch failure: $out" ;; esac
	git remote set-url origin "file://$repo"
)
# ...but on a shallow checkout a missing live commit proves nothing: hard failure.
shallow="$work/shallow"
git clone -q --depth 1 "file://$repo" "$shallow"
(
	cd "$shallow"
	# shellcheck source=./lib.sh
	. "$real_script_dir/lib.sh"
	out=$( ( is_superseded_deploy "$sha_new" 0123456789abcdef0123456789abcdef01234567 ) 2>&1 ) && fail "is_superseded_deploy: a shallow checkout missing the live commit did not die"
	case "$out" in *"could not determine"*) ;; *) fail "is_superseded_deploy: unexpected shallow failure: $out" ;; esac
)
pass "is_superseded_deploy decides forward/ancestor/self/nothing-live correctly"

# --- 1. a forward deploy establishes what is live --------------------------
deploy_log="$work/deploy-1.log"
deploy "$sha_live" v-live >"$deploy_log" 2>&1 || fail "initial deploy of $sha_live failed: $(cat "$deploy_log")"
[ "$(current_target)" = "releases/$sha_live" ] || fail "current does not point at the first release"
[ "$(deployed_field release)" = "$sha_live" ] || fail "DEPLOYED.json.release is not $sha_live"
pass "a forward deploy establishes the first release ($sha_live)"

# --- 2. a genuine forward deploy proceeds -----------------------------------
deploy_log="$work/deploy-2.log"
deploy "$sha_new" v-new >"$deploy_log" 2>&1 || fail "forward deploy of $sha_new failed: $(cat "$deploy_log")"
[ "$(current_target)" = "releases/$sha_new" ] || fail "current does not point at the forward release"
[ "$(deployed_field release)" = "$sha_new" ] || fail "DEPLOYED.json.release is not $sha_new"
[ "$(deployed_field previous_release)" = "$sha_live" ] || fail "DEPLOYED.json.previous_release is not $sha_live"
pass "a normal forward deploy is unaffected by the supersede gate"

# --- 3. an ancestor deploy stops successfully and touches nothing ----------
before_deployed="$(cat "$stack_base/DEPLOYED.json")"
before_current="$(current_target)"
before_releases="$(find "$stack_base/releases" -mindepth 1 -maxdepth 1 | sort)"
before_docker_calls=$(wc -l <"$docker_log" 2>/dev/null || echo 0)

deploy_log="$work/deploy-ancestor.log"
deploy "$sha_old" v-old >"$deploy_log" 2>&1 || fail "an ancestor deploy of $sha_old was expected to exit 0, log: $(cat "$deploy_log")"
grep -q "$sha_old" "$deploy_log" || fail "supersede log line does not name the incoming sha: $(cat "$deploy_log")"
grep -q "$sha_new" "$deploy_log" || fail "supersede log line does not name the live sha: $(cat "$deploy_log")"

after_deployed="$(cat "$stack_base/DEPLOYED.json")"
after_current="$(current_target)"
after_releases="$(find "$stack_base/releases" -mindepth 1 -maxdepth 1 | sort)"
after_docker_calls=$(wc -l <"$docker_log" 2>/dev/null || echo 0)

[ "$before_deployed" = "$after_deployed" ] || fail "DEPLOYED.json changed for a superseded deploy"
[ "$before_current" = "$after_current" ] || fail "current changed for a superseded deploy"
[ "$before_releases" = "$after_releases" ] || fail "the releases directory changed for a superseded deploy"
[ "$before_docker_calls" = "$after_docker_calls" ] || fail "docker compose was invoked for a superseded deploy"
[ ! -e "$stack_base/releases/$sha_old" ] || fail "a release directory was created for a superseded deploy"
pass "an ancestor deploy ($sha_old, behind live $sha_new) stops successfully and touches nothing"

# --- 4. redeploying the sha already live is unaffected by this gate --------
deploy_log="$work/deploy-same-sha.log"
rc=0
deploy "$sha_new" v-new-again >"$deploy_log" 2>&1 || rc=$?
[ "$rc" -ne 0 ] || fail "redeploying the already-live sha was expected to fail, as it did before this gate existed"
grep -q "already exists" "$deploy_log" \
	|| fail "redeploying the already-live sha did not hit the pre-existing immutable-release guard: $(cat "$deploy_log")"
pass "redeploying the sha already live still hits the pre-existing immutable-release guard, unchanged by the supersede gate"

# --- 5. a rollback to an older release still works --------------------------
rollback_log="$work/rollback.log"
"$rollback" --stack test --base "$stack_base" --port 19999 --timeout 5 --interval 1 \
	--deployed-by test-harness >"$rollback_log" 2>&1 || fail "rollback failed: $(cat "$rollback_log")"
[ "$(current_target)" = "releases/$sha_live" ] || fail "rollback did not move current back to $sha_live"
[ "$(deployed_field release)" = "$sha_live" ] || fail "DEPLOYED.json.release is not $sha_live after rollback"
pass "a rollback to the older release ($sha_live) still works -- rollback.sh never calls release.sh, so the gate cannot fire there"

# --- 6. a release whose /healthz reports mail=false is rolled back ----------
# Issue #277: #247's password reset shipped unable to send a mail on any stack,
# and every user was told to check their inbox anyway. A release that serves
# mail=false is exactly that release, so the gate has to refuse it rather than
# leave it live.
deploy_log="$work/deploy-mailless.log"
rc=0
FAKE_MAIL=false deploy "$sha_mailless" v-mailless >"$deploy_log" 2>&1 || rc=$?
[ "$rc" -ne 0 ] || fail "a release serving mail=false was expected to fail the health gate: $(cat "$deploy_log")"
grep -q "mail=false" "$deploy_log" \
	|| fail "the health gate failure does not name mail=false as the reason: $(cat "$deploy_log")"
[ "$(current_target)" = "releases/$sha_live" ] \
	|| fail "current was left pointing at the release that failed the mail check"
[ "$(deployed_field status)" = "rolled_back" ] \
	|| fail "DEPLOYED.json.status is not rolled_back after the mail check failed"
pass "a release whose /healthz reports mail=false fails the health gate and is rolled back"

# --- 7. a release that reports mail=true deploys normally -------------------
deploy_log="$work/deploy-mailok.log"
# LOR-73: a failing image prune after a healthy release must not fail the release.
printf '#!/usr/bin/env bash\nexit 1\n' >"$repo/scripts/deploy/prune-images.sh"
chmod +x "$repo/scripts/deploy/prune-images.sh"
FAKE_MAIL=true deploy "$sha_mailok" v-mailok >"$deploy_log" 2>&1 \
	|| fail "a release serving mail=true failed the health gate: $(cat "$deploy_log")"
[ "$(current_target)" = "releases/$sha_mailok" ] || fail "current does not point at the mail=true release"
[ "$(deployed_field status)" = "healthy" ] || fail "DEPLOYED.json.status is not healthy for the mail=true release"
pass "a release whose /healthz reports mail=true is unaffected by the new check, and a failing image prune does not fail it"

# --- 8. the landing is a second app on the same scripts (LOR-1327) ----------
# Its compose file reads LANDING_IMAGE and its project is canonry-landing-<stack>; a
# release that wrote WEB_IMAGE, or ran compose under the web's project name, would bring
# up a landing with no image, or one that shares volumes with the product's stack.
landing_base="$work/landing-base"
mkdir -p "$landing_base/shared"
cp "$stack_base/shared/secrets.env" "$landing_base/shared/secrets.env"
: >"$docker_log"
FAKE_BASE="$landing_base" "$repo/scripts/deploy/release.sh" --stack preview --app landing --base "$landing_base" --sha "$sha_live" \
	--version v-landing-1 --image "fake/canonry-landing:1" --compose-src "$compose_src" --port 19999 --timeout 5 \
	--interval 1 --deployed-by test-harness >"$work/deploy-landing.log" 2>&1 \
	|| fail "a landing release failed: $(cat "$work/deploy-landing.log")"
grep -q '^LANDING_IMAGE=fake/canonry-landing:1$' "$landing_base/current/.env" \
	|| fail "the landing release's .env has no LANDING_IMAGE"
! grep -q '^WEB_IMAGE=' "$landing_base/current/.env" || fail "the landing release's .env carries the web's image variable"
grep -q -- '--project-name canonry-landing-preview ' "$docker_log" \
	|| fail "compose did not run under the project canonry-landing-preview: $(cat "$docker_log")"
! grep -q -- '--project-name canonry-preview ' "$docker_log" || fail "the landing release ran compose under the web's project name"
FAKE_BASE="$landing_base" "$repo/scripts/deploy/release.sh" --stack preview --app landing --base "$landing_base" --sha "$sha_mailok" \
	--version v-landing-2 --image "fake/canonry-landing:2" --compose-src "$compose_src" --port 19999 --timeout 5 \
	--interval 1 --deployed-by test-harness >"$work/deploy-landing2.log" 2>&1 \
	|| fail "a second landing release failed: $(cat "$work/deploy-landing2.log")"
FAKE_BASE="$landing_base" "$rollback" --stack preview --app landing --base "$landing_base" --port 19999 --timeout 5 \
	--interval 1 >"$work/rollback-landing.log" 2>&1 \
	|| fail "a landing rollback failed: $(cat "$work/rollback-landing.log")"
[ "$(jq -r .image "$landing_base/DEPLOYED.json")" = "fake/canonry-landing:1" ] \
	|| fail "the landing rollback did not read LANDING_IMAGE back from the release it rolled back to"
pass "--app landing writes LANDING_IMAGE, runs under canonry-landing-<stack> and rolls back to its own image"

echo "all release-supersede tests passed"
