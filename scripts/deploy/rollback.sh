#!/usr/bin/env bash
# Manual rollback for a stack (SPEC.md #12: "rollback is a symlink flip plus
# a container recreate"). Same primitive release.sh uses automatically when
# a health gate fails, exposed here for an operator to run by hand -- the
# rehearsal this script's own test run performs, and the command a 3am
# incident reaches for (docs/deploy.md).
#
# Deliberately does not call release.sh. Rolling back means moving to an
# older release on purpose, which is exactly what release.sh's supersede
# gate (issue #228) refuses to do for a forward deploy, so this script
# flips `current` and runs compose itself instead of going through that
# path -- there is no gate here to bypass, and no flag needed for it.
#
# Usage:
#   rollback.sh --stack prod --base /opt/canonry/prod [--to SHA] \
#     [--app web|landing] [--port 5196] [--timeout 60] [--interval 3] [--deployed-by STRING]
#
# Without --to, rolls back to DEPLOYED.json's previous_release.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
# shellcheck source=./lib.sh
. ./lib.sh

stack="" base="" to="" app=web port=5196 timeout=60 interval=3 deployed_by="manual-rollback"

while [ $# -gt 0 ]; do
	case "$1" in
	--stack)
		stack="$2"
		shift 2
		;;
	--base)
		base="$2"
		shift 2
		;;
	--app)
		app="$2"
		shift 2
		;;
	--to)
		to="$2"
		shift 2
		;;
	--port)
		port="$2"
		shift 2
		;;
	--timeout)
		timeout="$2"
		shift 2
		;;
	--interval)
		interval="$2"
		shift 2
		;;
	--deployed-by)
		deployed_by="$2"
		shift 2
		;;
	*) die "unknown argument: $1" ;;
	esac
done

require_env stack base
require_cmd docker jq curl

# An earlier run killed mid-flip is put right first, so DEPLOYED.json and
# `current` agree again before this rollback reads either.
recover_from_crashed_deploy "$base" "$stack" "$port" "$timeout" "$interval" "$deployed_by" "$app"

deployed_json="$base/DEPLOYED.json"
from_release="$(current_release "$base" || true)"

if [ -z "$to" ]; then
	[ -f "$deployed_json" ] || die "no --to given and no $deployed_json to read previous_release from"
	to=$(jq -r '.previous_release // empty' "$deployed_json")
	[ -n "$to" ] || die "DEPLOYED.json has no previous_release recorded -- pass --to SHA explicitly"
fi

target_dir="$(release_dir "$base" "$to")"
[ -d "$target_dir" ] || die "release $to does not exist under $base/releases"
[ -f "$target_dir/.env" ] || die "release $to is missing .env, refusing to activate it"

# A rollback never moves a database between majors, so a target from before a Postgres
# move would start the old image on the new data (LOR-1223).
check_postgres_volume "$app" "$stack" "$target_dir" \
	|| die "not rolling back to $to: its Postgres major does not match the stack's data volume, and a rollback never changes a database's major"

target_version=$(grep -m1 '^APP_VERSION=' "$target_dir/.env" | cut -d= -f2-)
target_commit=$(grep -m1 '^APP_COMMIT=' "$target_dir/.env" | cut -d= -f2-)
image_var="$(app_image_var "$app")"
target_image=$(grep -m1 "^${image_var}=" "$target_dir/.env" | cut -d= -f2-)

# Same crash safety as release.sh: dying between the flip and the gate leaves a
# marker the next run recovers from.
write_deploy_marker "$(deploy_marker "$base")" "$stack" "$to" "$target_version" "$target_image" "$from_release" rollback

log "rolling back stack $stack from ${from_release:-<none>} to $to ($target_version)"
atomic_symlink "releases/$to" "$base/current"
compose_cmd "$app" "$stack" "$base/current" up -d --remove-orphans

url="http://127.0.0.1:${port}/healthz"
if poll_health "$url" "$target_version" "$target_commit" "$timeout" "$interval"; then
	write_deployed_json "$deployed_json" "$stack" "$to" "$target_version" "$target_commit" \
		"$target_image" "$deployed_by" "$from_release" "healthy" "manual rollback from ${from_release:-<none>}"
	clear_deploy_marker "$base"
	log "rollback complete: stack $stack now serving $to ($target_version)"
	exit 0
fi

log "CRITICAL: rolled back to $to but it is not serving healthy either -- inspect $base and the containers manually"
write_deployed_json "$deployed_json" "$stack" "$to" "$target_version" "$target_commit" \
	"$target_image" "$deployed_by" "$from_release" "unhealthy" "manual rollback from ${from_release:-<none>}, target also failed the health gate"
clear_deploy_marker "$base"
exit 1
