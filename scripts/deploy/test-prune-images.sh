#!/usr/bin/env bash
# LOR-73: prune-images.sh removes only the canonry-web / canonry-landing images that no
# retained release of any stack pins and no container uses, leaves every other
# repository alone, lists instead of removing under --dry-run, and serialises two
# concurrent runs. docker is a stub on PATH backed by plain files.
#
# Usage: scripts/deploy/test-prune-images.sh
set -euo pipefail
real_script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

fail() {
	echo "FAIL: $*" >&2
	exit 1
}
pass() { echo "ok - $*"; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
root="$work/apps"
bin="$work/bin"
mkdir -p "$bin"

W=ghcr.io/fiorelorenzo/canonry-web
L=ghcr.io/fiorelorenzo/canonry-landing
O=ghcr.io/fiorelorenzo/pitchbox

# image rows: repo, tag, id, digest
cat >"$work/images" <<EOT
$W	<none>	sha256:id-prod	sha256:d-prod
$W	<none>	sha256:id-prev	sha256:d-prev
$W	<none>	sha256:id-old	sha256:d-old
$W	<none>	sha256:id-run	sha256:d-run
$W	<none>	sha256:id-depl	sha256:d-depl
$L	<none>	sha256:id-lprod	sha256:d-lprod
$L	<none>	sha256:id-lold	sha256:d-lold
$O	<none>	sha256:id-other	sha256:d-other
EOT
echo "sha256:id-run" >"$work/running"

cat >"$bin/docker" <<'EOT'
#!/usr/bin/env bash
case "$1 $2" in
"image ls")
	repo="${@: -1}"
	awk -F'\t' -v r="$repo" '$1 == r' "$STUB_DIR/images"
	;;
"ps -aq") [ -s "$STUB_DIR/running" ] && echo container1 || true ;;
inspect*) cat "$STUB_DIR/running" ;;
"image inspect") echo 1048576 ;;
rmi*)
	echo "$2" >>"$STUB_DIR/rmi.log"
	;;
*) echo "unexpected docker $*" >&2; exit 99 ;;
esac
EOT
chmod +x "$bin/docker"
export PATH="$bin:$PATH" STUB_DIR="$work"

release() { # app stack sha image
	d="$root/$1/$2/releases/$3"
	mkdir -p "$d"
	printf 'FOO=bar\nWEB_IMAGE=%s\nLANDING_IMAGE=%s\n' "$4" "$4" >"$d/.env"
}
release canonry prod r1 "$W@sha256:d-prod"
release canonry preview r2 "$W@sha256:d-prev"
release canonry-landing prod r3 "$L@sha256:d-lprod"
mkdir -p "$root/canonry/prod"
printf '{"image":"%s"}' "$W@sha256:d-depl" >"$root/canonry/prod/DEPLOYED.json"

run() { "$real_script_dir/prune-images.sh" --apps-root "$root" "$@" 2>&1; }

out="$(run --dry-run)"
[ ! -e "$work/rmi.log" ] || fail "dry run removed something"
grep -q "would remove $W@sha256:d-old " <<<"$out" || fail "dry run does not list d-old: $out"
grep -q "would remove $L@sha256:d-lold " <<<"$out" || fail "dry run does not list d-lold"
grep -q "2 image reference(s) would be removed" <<<"$out" || fail "dry run count wrong: $out"
pass "dry run lists the two orphans and removes nothing"

run >/dev/null
sort "$work/rmi.log" >"$work/got"
printf '%s\n' "$L@sha256:d-lold" "$W@sha256:d-old" | sort >"$work/want"
diff "$work/want" "$work/got" || fail "wrong set removed"
pass "only the unpinned, unused canonry images are removed (other repos, running and DEPLOYED.json images stay)"

rm -f "$work/rmi.log"
rm -rf "$root/canonry" "$root/canonry-landing"
if run >/dev/null; then fail "ran with no pinned release"; fi
[ ! -e "$work/rmi.log" ] || fail "removed images with no pinned release"
pass "refuses to prune when no retained release pins anything"

# Concurrency: a second run waits for the lock instead of overlapping.
release canonry prod r1 "$W@sha256:d-prod"
exec 8>"$root/.prune-images.lock"
flock 8
if run --lock-wait 1 >/dev/null; then fail "ran while the lock was held"; fi
exec 8>&-
run >/dev/null || fail "did not run after the lock was released"
pass "concurrent runs are serialised by the lock"
