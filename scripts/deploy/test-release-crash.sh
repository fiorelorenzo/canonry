#!/usr/bin/env bash
# Tests the crash-safety marker (LOR-151): a release.sh or rollback.sh killed
# (kill -9) between the symlink flip and the health gate must not leave the host
# on an unverified release with DEPLOYED.json claiming otherwise. The next run
# finds DEPLOYING.json and recovers to the DEPLOYED.json-confirmed release before
# doing anything else.
#
# docker and curl are stubbed on PATH. The docker stub SIGKILLs its parent (the
# script under test) when FAKE_KILL_PARENT is set and the call is `compose up`, which is
# a real kill at exactly the point that matters: after the flip, before the gate. (The
# `compose config` the Postgres major guard runs before the flip is let through.)
#
# Usage: scripts/deploy/test-release-crash.sh
set -euo pipefail
real_script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

fail() {
	echo "FAIL: $*" >&2
	exit 1
}
pass() { echo "ok - $*"; }

work="$(mktemp -d)"
trap 'chmod -R u+w "$work" 2>/dev/null; rm -rf "$work"' EXIT

repo="$work/repo"
mkdir -p "$repo/scripts/deploy"
git -C "$repo" init -q
git -C "$repo" config user.email test@example.com
git -C "$repo" config user.name "crash test"
commit() {
	printf '%s\n' "$1" >"$repo/MARKER"
	git -C "$repo" add MARKER
	git -C "$repo" commit -q -m "$1"
	git -C "$repo" rev-parse HEAD
}
sha_a=$(commit a)
sha_b=$(commit b)
sha_c=$(commit c)
sha_d=$(commit d)
sha_e=$(commit e)
sha_f=$(commit f)
sha_g=$(commit g)
sha_h=$(commit h)
cp "$real_script_dir/lib.sh" "$real_script_dir/release.sh" "$real_script_dir/rollback.sh" \
	"$real_script_dir/prune-releases.sh" "$repo/scripts/deploy/"
chmod +x "$repo/scripts/deploy/"*.sh

stub_bin="$work/bin"
mkdir -p "$stub_bin"
cat >"$stub_bin/docker" <<'EOF'
#!/usr/bin/env bash
if [ -n "${FAKE_KILL_PARENT:-}" ] && [[ " $* " == *" up "* ]]; then
	kill -9 "$PPID"
	sleep 1
fi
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

base="$work/base"
mkdir -p "$base/shared"
export FAKE_BASE="$base"
printf 'DATABASE_URL=postgres://canonry:canonry@localhost:5432/canonry\nORIGIN=https://canonry.test\n' >"$base/shared/secrets.env"
compose_src="$work/compose.yml"
printf 'services: {}\n' >"$compose_src"

release="$repo/scripts/deploy/release.sh"
rollback="$repo/scripts/deploy/rollback.sh"

deploy() {
	"$release" --stack test --base "$base" --sha "$1" --version "v-$1" \
		--image "fake/web:$1" --compose-src "$compose_src" \
		--secrets-file "$base/shared/secrets.env" --port 19999 --timeout 3 \
		--interval 1 --keep 9 --deployed-by test
}
current() { readlink "$base/current"; }
field() { jq -r ".$1" "$base/DEPLOYED.json"; }
marker="$base/DEPLOYING.json"

deploy "$sha_a" >"$work/a.log" 2>&1 || fail "initial deploy failed: $(cat "$work/a.log")"
deploy "$sha_b" >"$work/b.log" 2>&1 || fail "second deploy failed: $(cat "$work/b.log")"
[ ! -e "$marker" ] || fail "a successful deploy left DEPLOYING.json behind"
[ "$(field release)" = "$sha_b" ] || fail "DEPLOYED.json is not at $sha_b"
pass "a normal deploy leaves no marker"

# --- release.sh killed after the flip ----------------------------------------
rc=0
FAKE_KILL_PARENT=1 deploy "$sha_c" >"$work/kill.log" 2>&1 || rc=$?
[ "$rc" -eq 137 ] || fail "release.sh was expected to die by SIGKILL (137), got $rc"
[ "$(current)" = "releases/$sha_c" ] || fail "kill did not land after the flip (current=$(current))"
[ -f "$marker" ] || fail "no DEPLOYING.json after a kill between flip and gate"
[ "$(jq -r .sha "$marker")" = "$sha_c" ] || fail "marker does not name the target release"
[ "$(field release)" = "$sha_b" ] || fail "DEPLOYED.json moved although the gate never resolved"
pass "a killed release.sh leaves a marker naming the unverified target"

# --- the next run self-heals before doing its own work -----------------------
deploy "$sha_d" >"$work/heal.log" 2>&1 || fail "run after the kill failed: $(cat "$work/heal.log")"
grep -q "recovery complete" "$work/heal.log" || fail "no recovery in the next run: $(cat "$work/heal.log")"
[ ! -e "$marker" ] || fail "marker survived the recovery and a clean deploy"
{ [ "$(field release)" = "$sha_d" ] && [ "$(current)" = "releases/$sha_d" ]; } || fail "follow-up deploy did not land"
[ "$(field previous_release)" = "$sha_b" ] || fail "recovery lost the last confirmed release ($(field previous_release))"
grep -q "removed unverified release $sha_c" "$work/heal.log" || fail "recovery did not log removing $sha_c: $(cat "$work/heal.log")"
[ ! -e "$base/releases/$sha_c" ] || fail "unverified release $sha_c still on disk"
pass "the next release.sh recovers to the last confirmed release, then deploys"

# --- retrying the very sha that was killed ends deployed ---------------------
FAKE_KILL_PARENT=1 deploy "$sha_e" >/dev/null 2>&1 || true
[ -f "$marker" ] || fail "kill of $sha_e left no marker"
deploy "$sha_e" >"$work/retry.log" 2>&1 || fail "retrying the killed sha failed: $(cat "$work/retry.log")"
{ [ "$(field release)" = "$sha_e" ] && [ "$(current)" = "releases/$sha_e" ] && [ ! -e "$marker" ]; } \
	|| fail "retried sha did not end deployed"
[ "$(field status)" = "healthy" ] || fail "retried sha is not healthy"
pass "release.sh killed then rerun with the same sha recovers, then deploys it"

# --- rollback.sh recovers a stale marker before rolling back -----------------
FAKE_KILL_PARENT=1 deploy "$sha_h" >/dev/null 2>&1 || true
[ -f "$marker" ] || fail "second kill left no marker"
"$rollback" --stack test --base "$base" --to "$sha_b" --port 19999 --timeout 3 --interval 1 \
	--deployed-by test >"$work/rb.log" 2>&1 || fail "rollback after crash failed: $(cat "$work/rb.log")"
grep -q "recovery complete" "$work/rb.log" || fail "rollback.sh did not recover first"
[ ! -e "$marker" ] || fail "marker survived rollback"
{ [ "$(current)" = "releases/$sha_b" ] && [ "$(field release)" = "$sha_b" ]; } || fail "rollback target not live"
pass "rollback.sh recovers a stale marker before rolling back"

# --- rollback.sh itself killed after the flip --------------------------------
rc=0
FAKE_KILL_PARENT=1 "$rollback" --stack test --base "$base" --to "$sha_a" --port 19999 \
	--timeout 3 --interval 1 >/dev/null 2>&1 || rc=$?
[ "$rc" -eq 137 ] || fail "rollback.sh was expected to die by SIGKILL, got $rc"
{ [ -f "$marker" ] && [ "$(jq -r .sha "$marker")" = "$sha_a" ]; } || fail "killed rollback left no marker for $sha_a"
[ "$(field release)" = "$sha_b" ] || fail "DEPLOYED.json moved during a killed rollback"
deploy "$sha_f" >"$work/f.log" 2>&1 || fail "deploy after killed rollback failed: $(cat "$work/f.log")"
{ [ ! -e "$marker" ] && [ "$(field previous_release)" = "$sha_b" ]; } || fail "did not recover to $sha_b after killed rollback"
pass "a killed rollback.sh is recovered by the next run"

# --- a gate that resolved as failed clears the marker ------------------------
rc=0
FAKE_DOWN=1 deploy "$sha_g" >"$work/g.log" 2>&1 || rc=$?
[ "$rc" -eq 1 ] || fail "failed gate was expected to exit 1"
[ ! -e "$marker" ] || fail "a resolved (rolled back) deploy left the marker behind"
pass "a gate that resolved as failed clears the marker"

# --- a killed FIRST deploy (nothing ever confirmed) does not wedge the stack -
base="$work/base2"
mkdir -p "$base/shared"
export FAKE_BASE="$base"
cp "$work/base/shared/secrets.env" "$base/shared/"
marker="$base/DEPLOYING.json"
sha_i=$(commit i)
sha_j=$(commit j)
cp "$real_script_dir/lib.sh" "$repo/scripts/deploy/"
FAKE_KILL_PARENT=1 deploy "$sha_i" >/dev/null 2>&1 || true
{ [ -f "$marker" ] && [ ! -e "$base/DEPLOYED.json" ]; } || fail "first-deploy kill did not leave a marker without DEPLOYED.json"
deploy "$sha_i" >"$work/first.log" 2>&1 || fail "retrying a killed first deploy failed: $(cat "$work/first.log")"
{ [ ! -e "$marker" ] && [ "$(field release)" = "$sha_i" ] && [ "$(field status)" = "healthy" ]; } \
	|| fail "killed first deploy did not end deployed"
pass "a killed first deploy is discarded and retried with the same sha"

# --- a marker that cannot be read stops with a readable message --------------
printf 'not json' >"$marker"
rc=0
deploy "$sha_j" >"$work/bad.log" 2>&1 || rc=$?
[ "$rc" -ne 0 ] || fail "a malformed marker was expected to stop the run"
grep -q "not a valid deploy marker" "$work/bad.log" || fail "malformed marker message missing: $(cat "$work/bad.log")"
grep -q "$marker" "$work/bad.log" || fail "malformed marker message does not name the file"
rm -f "$marker"
pass "a malformed marker dies naming the file and the manual fix"

# --- a marker without kind never deletes anything ----------------------------
jq -n --arg sha "$sha_i" '{sha: $sha}' >"$marker"
deploy "$sha_j" >"$work/nokind.log" 2>&1 || fail "deploy with a kind-less marker failed: $(cat "$work/nokind.log")"
[ -d "$base/releases/$sha_i" ] || fail "a kind-less marker caused a release to be deleted"
pass "a marker without kind is recovered but deletes nothing"

echo "all release-crash tests passed"
