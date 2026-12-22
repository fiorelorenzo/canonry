#!/usr/bin/env bash
# Drops the Qdrant collections tests leave behind on the shared dev instance (LOR-1658).
#
# A collection of canon is `UniverseLore_<owner>_<model>_<universe id>`. It is an orphan when
# its universe is in no database of the dev Postgres. An orphan is not dropped the
# first time it is seen: a vector test works on a fresh id that is in no database at all, and a
# universe can be deleted a moment before its collection. It is noted with the time, and dropped
# once it has been an orphan for a day. Any other collection is never a candidate.
#
# test-db-janitor.sh runs this first, so the databases it is about to drop still count.
#
# Usage: scripts/test-collection-janitor.sh [--dry-run]
set -euo pipefail

DRY_RUN=0
case "${1:-}" in
--dry-run) DRY_RUN=1 ;;
"") ;;
*)
	echo "usage: $0 [--dry-run]" >&2
	exit 1
	;;
esac

MIN_AGE=${CANONRY_ORPHAN_SECONDS:-86400}
NOTES="${CANONRY_ORPHAN_NOTES:-${XDG_STATE_HOME:-$HOME/.local/state}/canonry-orphan-collections}"

PG_CONTAINER="$(docker ps --filter 'name=canonry-dev-postgres' --format '{{.Names}}' | head -1)"
QDRANT_CONTAINER="$(docker ps --filter 'name=canonry-dev-qdrant' --format '{{.Names}}' | head -1)"
if [ -z "$PG_CONTAINER" ] || [ -z "$QDRANT_CONTAINER" ]; then
	echo "==> collections: the dev Postgres or Qdrant is not running, nothing checked"
	exit 0
fi
QDRANT="http://$(docker port "$QDRANT_CONTAINER" 6333/tcp | head -1)"

# The collections before the universes: one made in between has its universe in a database.
names="$(curl -fsS "$QDRANT/collections" | jq -r '.result.collections[].name' |
	grep -E '^UniverseLore_.+_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' || true)"

# No `-i`: it would read the loop's own list of databases as its input, and every universe of the
# ones after the first would look gone.
psql_on() { docker exec "$PG_CONTAINER" psql -U canonry -d "$1" -v ON_ERROR_STOP=1 -tAc "$2" </dev/null; }
universes="$(mktemp)"
kept="$(mktemp)"
trap 'rm -f "$universes" "$kept"' EXIT
# Every database, whatever its name: a dev server may run on any. Read into a variable first, so
# a failure stops the run instead of leaving an empty list, in which every universe looks gone.
list="$(psql_on postgres 'select datname from pg_database where not datistemplate')"
[ -n "$list" ] || exit 1
mapfile -t dbs <<<"$list"
for db in "${dbs[@]}"; do
	# A database that cannot be read could hold any of them: stop rather than guess. One dropped
	# since the list was made is gone with its universes.
	if ! ids="$(psql_on "$db" "select to_regclass('public.universe') is not null" 2>/dev/null)"; then
		exists="$(psql_on postgres "select 1 from pg_database where datname = '$db'")"
		[ -z "$exists" ] && continue
		echo "==> collections: cannot read database $db, nothing dropped" >&2
		exit 1
	fi
	if [ "$ids" = t ]; then psql_on "$db" 'select id from universe' >>"$universes"; fi
done

now="$(date +%s)"
mkdir -p "$(dirname "$NOTES")"
touch "$NOTES"
declare -A since=()
while read -r at name; do [ -n "${name:-}" ] && since["$name"]="$at"; done <"$NOTES"
declare -A live=()
while read -r id; do [ -n "$id" ] && live["$id"]=1; done <"$universes"

dropped=0
waiting=0
while read -r name; do
	[ -n "$name" ] || continue
	[ -n "${live["${name: -36}"]:-}" ] && continue
	at="${since["$name"]:-$now}"
	if [ $((now - at)) -lt "$MIN_AGE" ]; then
		echo "$at $name" >>"$kept"
		waiting=$((waiting + 1))
	elif [ "$DRY_RUN" -eq 1 ]; then
		echo "would drop $name"
	else
		curl -fsS -X DELETE "$QDRANT/collections/$name" >/dev/null
		dropped=$((dropped + 1))
	fi
done <<<"$names"

[ "$DRY_RUN" -eq 1 ] || cp "$kept" "$NOTES"
echo "==> collections: dropped $dropped, $waiting orphan(s) noted and not a day old yet"
