#!/usr/bin/env bash
# Tests resolve-release.sh (LOR-1328): which app a tag releases and what version each app
# reports. The failure this locks down is the expensive one: a tag deploying the wrong app
# to prod, or the old bare `v1.2.3` tags deploying anything at all. Also that a preview's
# version is counted from the app's OWN last release, never the other app's.
#
# Fake tags in a throwaway repo; nothing is pushed and nothing needs the network.
#
# Usage: scripts/deploy/test-resolve-release.sh
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tool="$here/resolve-release.sh"
failures=0
pass() { echo "ok - $*"; }
fail() {
	echo "FAIL: $*" >&2
	failures=$((failures + 1))
}
expect() { # NAME WANT GOT
	if [ "$2" = "$3" ]; then pass "$1"; else fail "$1: wanted '$2', got '$3'"; fi
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
git init -q .
git config user.email t@t
git config user.name t
git config commit.gpgsign false
git config tag.gpgsign false

commit() { git commit -q --allow-empty -m "$1"; }
commit one
c1=$(git rev-parse HEAD)
git tag v0.9.0 # an old bare tag on the same commit, as the real history has
git tag app-v0.9.0
commit two
git tag landing-v0.4.0
commit three
c3=$(git rev-parse HEAD)

# --- ref -> app ----------------------------------------------------------------
for ref in app-v0.9.1 app-v10.20.30; do expect "$ref releases web" web "$("$tool" app "$ref")"; done
expect "landing-v0.5.0 releases landing" landing "$("$tool" app landing-v0.5.0)"
for ref in v1.2.3 v0.9.0 main "$c3" app-v1.0 app-v1.0.0-rc.1 landing-v2 xapp-v1.0.0 app-v1.0.0.1; do
	expect "'$ref' releases nothing" "" "$("$tool" app "$ref")"
done

# --- app + sha -> version ------------------------------------------------------
expect "a tagged commit reports its tag (web)" app-v0.9.0 "$("$tool" version web "$c1")"
expect "a tagged commit reports its tag (landing)" landing-v0.4.0 "$("$tool" version landing "$(git rev-parse landing-v0.4.0)")"
short=$(git rev-parse --short HEAD)
expect "web preview counts from app-v0.9.0, not from the landing tag" "app-v0.9.0-2-g$short" "$("$tool" version web "$c3")"
expect "landing preview counts from landing-v0.4.0, not from the bare v tag" "landing-v0.4.0-1-g$short" "$("$tool" version landing "$c3")"

# An app with no tag of its own yet reports the short sha, not another app's tag.
git tag -d app-v0.9.0 >/dev/null
expect "an app with no release tag reports the short sha" "$short" "$("$tool" version web "$c3")"

# A pre-release tag is not a release: previews count from the last real one.
git tag app-v0.9.0 c1 2>/dev/null || git tag app-v0.9.0 "$c1"
git tag app-v1.0.0-rc.1 "$c3"
expect "a pre-release tag is not a describe base" "app-v0.9.0-2-g$short" "$("$tool" version web "$c3")"
expect "a pre-release tag is not an exact version" "app-v0.9.0-2-g$short" "$("$tool" version web "$c3")"

# One commit carrying two tags of one app reports the newest.
git tag landing-v0.4.1 "$c3"
git tag landing-v0.10.0 "$c3"
expect "two tags on a commit: the newest by version, not by string" landing-v0.10.0 "$("$tool" version landing "$c3")"

[ "$failures" -eq 0 ] || { echo "$failures failure(s)" >&2; exit 1; }
