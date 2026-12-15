#!/usr/bin/env bash
# Tests scripts/release-plan (LOR-1329) against a throwaway repo with a small fixture
# workspace, a bare remote, and a stub CI gate standing in for verify-ci.sh.
#
# The cases are the policy: which commits belong to which app, which version they earn
# (feat -> minor, fix/perf/refactor/chore -> patch, `!` or BREAKING CHANGE -> major, but
# minor while 0.x), that docs/test-only history proposes nothing, that the default pushes
# nothing, and that --tag tags the newest commit whose CI is green and re-plans up to it.
#
# Usage: scripts/deploy/test-release-plan.sh
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tool="$here/../release-plan"

failures=0
pass() { echo "ok - $*"; }
fail() {
	echo "FAIL: $*" >&2
	failures=$((failures + 1))
}
eq() { if [ "$2" = "$3" ]; then pass "$1"; else fail "$1: wanted [$2], got [$3]"; fi; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
repo="$work/repo"
remote="$work/remote.git"

write_pkg() { # dir name deps...
	local dir="$1" name="$2"
	shift 2
	mkdir -p "$repo/$dir"
	local deps="" d
	for d in "$@"; do deps="$deps\"$d\": \"workspace:*\","; done
	printf '{"name": "%s", "version": "0.0.0", "dependencies": {%s "left-pad": "1.3.0"}}\n' "$name" "$deps" >"$repo/$dir/package.json"
}

git init -q --bare "$remote"
mkdir -p "$repo/scripts/deploy" "$repo/docs"
cp "$here/apps.json" "$repo/scripts/deploy/apps.json"
printf 'packages:\n  - apps/*\n  - packages/*\n' >"$repo/pnpm-workspace.yaml"
write_pkg apps/web web @fx/tokens
write_pkg apps/landing landing @fx/tokens
write_pkg packages/tokens @fx/tokens
echo '{"name": "root"}' >"$repo/package.json"
echo doc >"$repo/docs/a.md"
git -C "$repo" init -q -b main
git -C "$repo" config user.email test@example.com
git -C "$repo" config user.name "release plan test"
git -C "$repo" remote add origin "$remote"

# commit "subject" [body] PATH... : one edit per path, prints nothing.
n=0
commit() {
	local subject="$1" body="$2" p
	shift 2
	for p in "$@"; do
		mkdir -p "$repo/$(dirname "$p")"
		echo "edit $((n += 1))" >>"$repo/$p"
	done
	git -C "$repo" add -A
	git -C "$repo" commit -q -m "$subject" -m "$body"
}
plan() { "$tool" --root "$repo" --ref main --json; }
field() { plan | jq -r "$1"; }

commit "chore: base" "" README.md apps/web/a.ts apps/landing/a.ts
git -C "$repo" tag -a app-v0.3.4 -m x
git -C "$repo" tag -a landing-v1.2.3 -m x
git -C "$repo" tag -a app-v0.3.10 -m x # sorts above 0.3.4 by version, not by text
git -C "$repo" tag app-v0.4.0-rc.1     # not a release tag
git -C "$repo" tag -a v9.9.9 -m x      # the old single tag releases nothing

eq "nothing since the tags proposes nothing" "null null" "$(field '[.[].next_tag] | map(tostring) | join(" ")')"
eq "the last tag is the highest strict release tag" "app-v0.3.10" "$(field '.[0].last_tag')"

commit "docs: reword the guide" "" docs/a.md
commit "ci: tweak the workflow" "" .github/workflows/ci.yml
commit "test(web): cover a thing (#1)" "" apps/web/a.test.ts
eq "unrelated and test-only history lists only what builds into the app" "1 0" "$(field '[.[].commits | length] | map(tostring) | join(" ")')"
eq "a test-only commit proposes no release" "none" "$(field '.[0].bump')"

commit "fix(web): stop a crash (#2)" "" apps/web/b.ts
eq "a fix is a patch, counted from the highest tag" "app-v0.3.11" "$(field '.[0].next_tag')"
eq "a web-only fix leaves the landing alone" "null" "$(field '.[1].next_tag')"

commit "perf(web): faster list (#3)" "" apps/web/c.ts
commit "feat(landing): a new section (#4)" "" apps/landing/b.ts
eq "a feat in the landing is a minor of the landing" "landing-v1.3.0" "$(field '.[1].next_tag')"
eq "a perf commit alone does not outrank a fix" "app-v0.3.11" "$(field '.[0].next_tag')"

commit "feat(tokens): a shared token (#5)" "" packages/tokens/t.css
eq "a shared package commit reaches both apps" "app-v0.4.0 landing-v1.3.0" "$(field '[.[].next_tag] | join(" ")')"

commit "chore(deps): bump left-pad (#6)" "" pnpm-lock.yaml
eq "a chore that changes what builds counts as a patch (in a minor plan it adds nothing)" "app-v0.4.0" "$(field '.[0].next_tag')"
eq "PR numbers are read from the subject" "2 3 5 6" "$(field '.[0].commits | map(.pr | tostring) | join(" ")' | sed 's/ /\n/g' | grep -v '^1$' | paste -sd' ')"

# 0.x stays 0.x on a breaking change; 1.x+ goes major.
commit "refactor(web)!: rename the thing (#7)" "" apps/web/d.ts
eq "a breaking change in 0.x is a minor" "app-v0.4.0" "$(field '.[0].next_tag')"
commit "fix(landing): a typo (#8)" "BREAKING CHANGE: the url moved" apps/landing/c.ts
eq "a BREAKING CHANGE footer in 1.x is a major" "landing-v2.0.0" "$(field '.[1].next_tag')"

out=$("$tool" --root "$repo" --ref main)
for want in "Features:" "Fixes:" "Breaking changes:" "(#5)" "app-v0.3.10 -> app-v0.4.0" "landing-v1.2.3 -> landing-v2.0.0" "nothing is tagged or pushed"; do
	if grep -qF -- "$want" <<<"$out"; then pass "notes say '$want'"; else fail "notes miss '$want': $out"; fi
done
eq "the default run pushed nothing" "" "$(git -C "$remote" tag --list)"

# --- --tag ------------------------------------------------------------------
git -C "$repo" push -q origin main
red=$(git -C "$repo" rev-parse HEAD)
green=$(git -C "$repo" rev-parse HEAD~1) # the landing fix is red, so the commit before is the newest green one

# The tool runs <root>/scripts/deploy/verify-ci.sh, so the fixture carries its own stub.
cat >"$repo/scripts/deploy/verify-ci.sh" <<'STUB'
#!/usr/bin/env bash
# stands in for verify-ci.sh: every sha is green except those in $RED; $BROKEN is a fault
sha=""
while [ $# -gt 0 ]; do case "$1" in --sha) sha="$2"; shift 2 ;; *) shift ;; esac; done
[ -z "${BROKEN:-}" ] || { echo "ERROR: gh: not logged in" >&2; exit 1; }
for r in $RED; do [ "$r" = "$sha" ] && { echo "ERROR: a ci.yml run for $sha did not pass" >&2; exit 1; }; done
exit 0
STUB
chmod +x "$repo/scripts/deploy/verify-ci.sh"
echo scripts/deploy/verify-ci.sh >>"$repo/.git/info/exclude"

if RED="$red" "$tool" --root "$repo" --ref origin/main --tag nope >/dev/null 2>&1; then fail "an unknown app is refused"; else pass "an unknown app is refused"; fi

# Only the remote's main is releasable, and a fault in the CI check is not a red commit.
git -C "$repo" checkout -q -b feature
commit "feat(landing): unmerged (#9)" "" apps/landing/z.ts
if "$tool" --root "$repo" --ref feature --tag landing >/dev/null 2>&1; then fail "--tag refuses a --ref other than origin/main"; else pass "--tag refuses a --ref other than origin/main"; fi
eq "and pushed nothing" "" "$(git -C "$remote" tag --list 'landing-*' | grep -v '^landing-v1.2.3$' || true)"
git -C "$repo" checkout -q main
git -C "$repo" branch -q -D feature
if err=$(BROKEN=1 "$tool" --root "$repo" --ref origin/main --tag landing 2>&1 >/dev/null); then
	fail "a CI check fault aborts"
elif grep -q "not logged in" <<<"$err"; then
	pass "a CI check fault aborts and says why"
else
	fail "fault not surfaced: $err"
fi
eq "and tagged nothing" "" "$(git -C "$remote" tag --list 'landing-*' | grep -v '^landing-v1.2.3$' || true)"

RED="$red" "$tool" --root "$repo" --ref origin/main --tag landing >/dev/null
eq "--tag pushed the landing tag" "landing-v1.3.0" "$(git -C "$remote" tag --list 'landing-*' | grep -v '^landing-v1.2.3$' || true)"
eq "it sits on the newest green commit, not on a red head" "$green" "$(git -C "$remote" rev-parse 'landing-v1.3.0^{commit}')"
eq "the version comes from the commits up to that commit (the breaking one is red and left out)" "feat" "$(git -C "$repo" tag -l --format='%(contents)' landing-v1.3.0 | grep -q 'a new section' && echo feat)"
eq "the app that was not asked for is not tagged" "" "$(git -C "$remote" tag --list 'app-*')"

if RED="$red" "$tool" --root "$repo" --ref origin/main --tag landing >/dev/null 2>&1; then fail "a repeated tag is refused"; else pass "a repeated tag is refused (nothing left to release)"; fi

# Nothing green since the last tag: refused, nothing pushed.
all_red=$(git -C "$repo" rev-list --first-parent app-v0.3.10..main | paste -sd' ')
if RED="$all_red" "$tool" --root "$repo" --ref origin/main --tag web >/dev/null 2>&1; then fail "no green commit is refused"; else pass "no green commit is refused"; fi
eq "and nothing was pushed for the app" "" "$(git -C "$remote" tag --list 'app-*')"

RED="$red" "$tool" --root "$repo" --ref origin/main --tag web >/dev/null
eq "--tag web tags its own prefix" "app-v0.4.0" "$(git -C "$remote" tag --list 'app-*')"
eq "the tag is annotated" "tag" "$(git -C "$repo" cat-file -t app-v0.4.0)"

if [ "$failures" -ne 0 ]; then
	printf '\n%d check(s) failed.\n' "$failures" >&2
	exit 1
fi
printf '\nrelease-plan proposes from the right commits and pushes only when asked.\n'
