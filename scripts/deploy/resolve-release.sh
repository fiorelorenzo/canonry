#!/usr/bin/env bash
# Which app a ref releases, and what version it reports (LOR-1328).
#
# Each app ships on its own tag, `<tagPrefix>X.Y.Z` with the prefix in scripts/deploy/apps.json:
# `app-v0.9.1` releases the web, `landing-v0.5.0` the landing. A bare `v1.2.3` is the
# history of the one-tag-for-everything days and releases nothing.
#
# Usage:
#   resolve-release.sh app REF            prints the app REF is a release tag of; nothing for
#                                         any other ref (a branch, a sha, `v1.2.3`, `app-v1.0`)
#   resolve-release.sh version APP SHA    prints the version APP reports for SHA: the exact tag
#                                         at SHA if it is one of APP's release tags, else
#                                         `git describe` against APP's own tags, so a preview
#                                         reads `app-v0.9.0-12-gabc1234`, never another app's
#                                         tag; with no tag of its own yet, the short sha
# Run from inside a checkout that has the tags. Reads apps.json next to this script, or the
# file named by APPS_JSON.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
apps_json="${APPS_JSON:-$here/apps.json}"

prefix_of() {
	jq -er --arg app "$1" '.apps[$app].tagPrefix' "$apps_json" || {
		echo "resolve-release: no app named $1 with a tagPrefix in $apps_json" >&2
		exit 1
	}
}

# The pattern a release tag of PREFIX must match. Strict on purpose: `app-v1.0.0-rc.1`
# or `landing-v2` is not a release, and a prod deploy is not the place to be generous.
tag_regex() { printf '^%s[0-9]+\\.[0-9]+\\.[0-9]+$' "$1"; }

case "${1:-}" in
app)
	ref="${2:?usage: resolve-release.sh app REF}"
	for app in $(jq -r '.apps | keys[]' "$apps_json"); do
		if [[ "$ref" =~ $(tag_regex "$(prefix_of "$app")") ]]; then
			echo "$app"
			exit 0
		fi
	done
	;;
version)
	app="${2:?usage: resolve-release.sh version APP SHA}"
	sha="${3:?usage: resolve-release.sh version APP SHA}"
	prefix="$(prefix_of "$app")"
	# `--match` is a glob, so the strict shape is enforced on what it returns instead.
	exact=$(git tag --points-at "$sha" --list "${prefix}*.*.*" | grep -E "$(tag_regex "$prefix")" | sort -V | tail -1 || true)
	if [ -n "$exact" ]; then
		echo "$exact"
	else
		git describe --tags --always --match "${prefix}[0-9]*.[0-9]*.[0-9]*" --exclude "${prefix}*-*" "$sha"
	fi
	;;
*)
	echo "usage: resolve-release.sh app REF | version APP SHA" >&2
	exit 2
	;;
esac
