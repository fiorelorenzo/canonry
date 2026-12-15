#!/usr/bin/env bash
# Tests affected-apps.py (LOR-1327): which of the two apps a preview deploy has to ship.
#
# The failure this locks down is a quiet one in both directions. Shipping an app whose
# inputs did not move is only waste, but skipping one whose inputs did leaves its preview
# on old code behind a green CI badge, and nothing looks wrong until somebody reads the
# served commit. So the cases below are the policy, stated as commits:
#
#   - a docs-only or CI-only merge deploys nothing;
#   - apps/landing deploys the landing only, apps/web the web only;
#   - a shared package deploys both when both depend on it, and a package only one app
#     depends on (even through another package) deploys that one;
#   - a package neither app depends on deploys neither;
#   - a lockfile or root change deploys both;
#   - a deploy script that release.sh bundles into every release deploys both, while the
#     tests, fixtures, the resolver and apps.json, which nothing running reads, deploy nothing;
#   - each app is compared against its own live commit, so one that missed an earlier merge
#     is caught up by the next one;
#   - an unknown live commit (empty, malformed, not in the checkout) deploys the app.
#
# A throwaway git repo with a small fixture workspace holds the history, so the graph is
# the fixture's and a real package gaining or losing a dependent cannot break this test.
# The last two cases read the real repository: that the product's own graph still reaches
# both apps from @canonry/tokens is the one fact the card states outright.
#
# Usage: scripts/deploy/test-affected-apps.sh
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tool="$here/affected-apps.py"

failures=0
pass() { echo "ok - $*"; }
fail() {
	echo "FAIL: $*" >&2
	failures=$((failures + 1))
}

# expect NAME 'web landing' RESULT_JSON: the deploying apps, space separated, in order.
expect() {
	local name="$1" want="$2" json="$3" got
	got=$(printf '%s' "$json" | jq -r '.apps | join(" ")')
	if [ "$got" = "$want" ]; then pass "$name"; else
		fail "$name: wanted [$want], got [$got]"
		printf '%s\n' "$json" >&2
	fi
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
repo="$work/repo"

write_pkg() { # dir name deps...
	local dir="$1" name="$2"
	shift 2
	mkdir -p "$repo/$dir"
	local deps="" d
	for d in "$@"; do deps="$deps\"$d\": \"workspace:*\","; done
	printf '{"name": "%s", "version": "0.0.0", "dependencies": {%s "left-pad": "1.3.0"}}\n' "$name" "$deps" >"$repo/$dir/package.json"
}

mkdir -p "$repo/scripts/deploy"
cp "$here/apps.json" "$repo/scripts/deploy/apps.json"
printf 'packages:\n  - apps/*\n  - packages/*\n' >"$repo/pnpm-workspace.yaml"
write_pkg apps/web web @fx/db @fx/tokens
write_pkg apps/landing landing @fx/tokens
write_pkg packages/db @fx/db @fx/lang
write_pkg packages/lang @fx/lang
write_pkg packages/tokens @fx/tokens
write_pkg packages/bench @fx/bench @fx/db
mkdir -p "$repo/docs" "$repo/.github/workflows" "$repo/docker/deploy" "$repo/scripts"
echo '{"name": "root"}' >"$repo/package.json"
echo lock >"$repo/pnpm-lock.yaml"
echo doc >"$repo/docs/deploy.md"
echo ci >"$repo/.github/workflows/ci.yml"
echo df >"$repo/docker/Dockerfile"
echo c >"$repo/docker/deploy/compose.deploy.yml"
echo s >"$repo/scripts/build.sh"
mkdir -p "$repo/scripts/deploy/fixtures/verify-ci"
for f in lib.sh release.sh test-release-crash.sh affected-apps.py fixtures/verify-ci/run.json; do echo x >"$repo/scripts/deploy/$f"; done
git -C "$repo" init -q
git -C "$repo" config user.email test@example.com
git -C "$repo" config user.name "affected test"
git -C "$repo" add -A
git -C "$repo" commit -q -m base
base=$(git -C "$repo" rev-parse HEAD)

# change PATH... : commits one edit to each path and prints the new head.
change() {
	local p
	for p in "$@"; do
		mkdir -p "$repo/$(dirname "$p")"
		echo "edit $RANDOM" >>"$repo/$p"
	done
	git -C "$repo" add -A
	git -C "$repo" commit -q -m "change $*"
	git -C "$repo" rev-parse HEAD
}

# run HEAD WEB_LIVE LANDING_LIVE
run() { "$tool" --root "$repo" --head "$1" --live "web=$2" --live "landing=$3"; }

# Both previews serve the previous head before each merge, which is what a stack that
# deployed everything it was told to looks like.
live=$base
merge() { # NAME WANT PATH...
	local name="$1" want="$2"
	shift 2
	head=$(change "$@")
	expect "$name" "$want" "$(run "$head" "$live" "$live")"
	live=$head
}

merge "a docs-only merge deploys nothing" "" docs/deploy.md
merge "a CI and scripts merge deploys nothing" "" .github/workflows/ci.yml scripts/build.sh
merge "apps/landing deploys only the landing" "landing" apps/landing/src/page.svelte
merge "apps/web deploys only the web" "web" apps/web/src/page.svelte
merge "a package both apps use deploys both" "web landing" packages/tokens/tokens.css
merge "a package one app reaches through another deploys that app" "web" packages/lang/index.ts
merge "a package no app depends on deploys nothing" "" packages/bench/run.ts
merge "the lockfile deploys both" "web landing" pnpm-lock.yaml
merge "the root package.json deploys both" "web landing" package.json
merge "a shipped deploy script deploys both" "web landing" scripts/deploy/lib.sh
merge "a deploy script's test deploys nothing" "" scripts/deploy/test-release-crash.sh
merge "a deploy test fixture deploys nothing" "" scripts/deploy/fixtures/verify-ci/run.json
merge "the resolver itself deploys nothing" "" scripts/deploy/affected-apps.py
# Not through `merge`: that appends a line to the file, which would break the JSON the
# later cases read.
expect "apps.json deploys nothing" "" "$(printf 'scripts/deploy/apps.json\n' | "$tool" --root "$repo" --changed-files -)"
merge "the web image's Dockerfile deploys only the web" "web" docker/Dockerfile
merge "the web compose file deploys only the web" "web" docker/deploy/compose.deploy.yml
merge "a change to two apps deploys both" "web landing" apps/web/src/a.svelte apps/landing/src/a.svelte

# Each app is compared with its own live commit. Here the landing is one merge ahead of the
# web: the web preview still serves $live, the landing preview already serves the head that
# changed only apps/landing, so the next docs merge must still catch the web up.
web_edit=$(change apps/web/src/other.svelte)
landing_edit=$(change apps/landing/src/other.svelte)
head=$(change docs/deploy.md)
expect "an app that missed an earlier merge is caught up by a later docs merge" "web" "$(run "$head" "$live" "$landing_edit")"
expect "an app already serving the head deploys nothing" "" "$(run "$head" "$head" "$head")"
expect "a landing that is behind the web is caught up too" "web landing" "$(run "$head" "$live" "$web_edit")"

expect "an empty live commit deploys that app" "landing" "$(run "$head" "$head" "")"
expect "a malformed live commit deploys that app" "web" "$(run "$head" "not-a-sha" "$head")"
expect "a live commit this checkout does not have deploys that app" "web landing" \
	"$(run "$head" "0123456789abcdef0123456789abcdef01234567" "0123456789abcdef0123456789abcdef01234567")"
expect "no --live at all deploys everything" "web landing" "$("$tool" --root "$repo" --head "$head")"

# The real repository: the product's own graph, and the policy's two non-package inputs.
# `--changed-files` skips git so the answer depends on the workspace and apps.json only.
real() { printf '%s\n' "$@" | "$tool" --root "$here/../.." --changed-files -; }
expect "in this repository @canonry/tokens deploys both apps" "web landing" "$(real packages/tokens/package.json)"
expect "in this repository docs and workflows deploy nothing" "" "$(real docs/deploy.md .github/workflows/deploy.yml README.md)"
expect "in this repository a shipped deploy script deploys both" "web landing" "$(real scripts/deploy/release.sh)"
expect "in this repository the deploy tests and resolver deploy nothing" "" \
	"$(real scripts/deploy/test-affected-apps.sh scripts/deploy/affected-apps.py scripts/deploy/apps.json)"
expect "in this repository apps/landing deploys the landing only" "landing" "$(real apps/landing/src/routes/+page.svelte)"
expect "in this repository a web-only package deploys the web only" "web" "$(real packages/ai/package.json)"

[ "$failures" -eq 0 ] || {
	echo "$failures failure(s)" >&2
	exit 1
}
echo "all affected-apps cases passed"
