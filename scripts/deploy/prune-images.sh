#!/usr/bin/env bash
# Removes the docker images no retained release of this product references any more
# (LOR-73). prune-releases.sh keeps the last N release dirs per stack, but every
# release pulls a ~700 MB image by digest and nothing removed the ones a deleted
# release had pinned: 242 canonry-web images piled up on prodbox, a shared host.
#
# What survives, any one of these is enough:
#   - a digest (or tag) pinned by WEB_IMAGE / SOUND_IMAGE / LANDING_IMAGE in the .env of any
#     retained release of ANY stack and app under APPS_ROOT (prod and preview of
#     canonry and canonry-landing), or by a stack's DEPLOYED.json / DEPLOYING.json;
#   - an image a container, running or stopped, was created from.
# Only the repositories listed in IMAGE_REPOS are ever looked at. Every other
# image on the box is invisible to this script, and it never runs a box-wide
# `docker image prune -a` or `docker builder prune`.
#
# Safe to run from two stacks' deploys at once: a flock on APPS_ROOT serialises
# them, so one never decides from a listing the other is half way through.
# If no retained release pins anything it refuses to prune at all, since that
# means APPS_ROOT is wrong, not that every image is garbage.
#
# Usage: prune-images.sh [--apps-root DIR] [--dry-run] [--lock-file PATH] [--lock-wait SECONDS]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
# shellcheck source=./lib.sh
. ./lib.sh

apps_root="/opt/apps"
dry_run=0
lock_wait=300
lock_file=""

IMAGE_REPOS=(ghcr.io/fiorelorenzo/canonry-web ghcr.io/fiorelorenzo/canonry-sound ghcr.io/fiorelorenzo/canonry-landing)
APP_DIRS=(canonry canonry-landing)
STACKS=(prod preview)

while [ $# -gt 0 ]; do
	case "$1" in
	--apps-root)
		apps_root="$2"
		shift 2
		;;
	--dry-run)
		dry_run=1
		shift
		;;
	--lock-file)
		lock_file="$2"
		shift 2
		;;
	--lock-wait)
		lock_wait="$2"
		shift 2
		;;
	*) die "unknown argument: $1" ;;
	esac
done

require_cmd docker flock jq
[ -d "$apps_root" ] || die "apps root not found: $apps_root"

lock_file="${lock_file:-$apps_root/.prune-images.lock}"
exec 9>"$lock_file"
flock -w "$lock_wait" 9 || die "could not take the image prune lock on $lock_file within ${lock_wait}s"

# --- what the retained releases pin ---------------------------------------
pinned_refs=()
add_pin() {
	[ -n "$1" ] && pinned_refs+=("$1")
	return 0
}
for app_dir in "${APP_DIRS[@]}"; do
	for stack in "${STACKS[@]}"; do
		base="$apps_root/$app_dir/$stack"
		for env_file in "$base"/releases/*/.env; do
			[ -f "$env_file" ] || continue
			while IFS= read -r line; do
				add_pin "${line#*=}"
			done < <(grep -E '^(WEB_IMAGE|SOUND_IMAGE|LANDING_IMAGE)=' "$env_file" || true)
		done
		for marker in "$base/DEPLOYED.json" "$base/DEPLOYING.json"; do
			[ -f "$marker" ] || continue
			add_pin "$(jq -r '.image // empty' "$marker")"
		done
	done
done
[ "${#pinned_refs[@]}" -gt 0 ] || die "no retained release under $apps_root pins an image; refusing to prune (wrong --apps-root?)"

is_pinned() {
	local ref
	for ref in "${pinned_refs[@]}"; do
		[ "$ref" = "$1" ] && return 0
	done
	return 1
}

# --- what containers use ----------------------------------------------------
in_use_ids=" "
mapfile -t container_ids < <(docker ps -aq --no-trunc)
if [ "${#container_ids[@]}" -gt 0 ]; then
	while IFS= read -r id; do
		in_use_ids+="$id "
	done < <(docker inspect --format '{{.Image}}' "${container_ids[@]}")
fi

# --- decide ---------------------------------------------------------------
# One row per image reference: repo, tag, id, digest. Pass 1 collects the image ids
# that a pinned row protects (one image can carry several references), pass 2 picks
# the references nothing protects.
rows=()
for repo in "${IMAGE_REPOS[@]}"; do
	while IFS=$'\t' read -r r tag id digest; do
		[ "$r" = "$repo" ] || continue
		rows+=("$r"$'\t'"$tag"$'\t'"$id"$'\t'"$digest")
	done < <(docker image ls --digests --no-trunc --format '{{.Repository}}	{{.Tag}}	{{.ID}}	{{.Digest}}' "$repo")
done

protected_ids="$in_use_ids"
for row in "${rows[@]}"; do
	IFS=$'\t' read -r r tag id digest <<<"$row"
	if is_pinned "$r@$digest" || { [ "$tag" != "<none>" ] && is_pinned "$r:$tag"; }; then
		protected_ids+="$id "
	fi
done

victims=() victim_ids=()
for row in "${rows[@]}"; do
	IFS=$'\t' read -r r tag id digest <<<"$row"
	case "$protected_ids" in *" $id "*) continue ;; esac
	if [ "$tag" != "<none>" ]; then
		victims+=("$r:$tag")
	elif [ "$digest" != "<none>" ]; then
		victims+=("$r@$digest")
	else
		continue
	fi
	victim_ids+=("$id")
done

total=0 removed=0
for i in "${!victims[@]}"; do
	size="$(docker image inspect --format '{{.Size}}' "${victim_ids[$i]}" 2>/dev/null || echo 0)"
	if [ "$dry_run" -eq 1 ]; then
		log "would remove ${victims[$i]} (${size} bytes)"
		total=$((total + size))
		removed=$((removed + 1))
	elif docker rmi "${victims[$i]}" >/dev/null; then
		log "removed ${victims[$i]} (${size} bytes)"
		total=$((total + size))
		removed=$((removed + 1))
	else
		log "WARNING: could not remove ${victims[$i]}, leaving it"
	fi
done

if [ "$dry_run" -eq 1 ]; then
	log "dry run: $removed image reference(s) would be removed, about $((total / 1048576)) MiB (shared layers counted once per image, so an upper bound); ${#rows[@]} considered"
else
	log "image prune complete: $removed removed, about $((total / 1048576)) MiB freed; ${#rows[@]} considered"
fi
