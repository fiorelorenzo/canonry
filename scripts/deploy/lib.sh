#!/usr/bin/env bash
# Shared helpers for the release/rollback/backup scripts under scripts/deploy/.
# Sourced, never executed directly. Every script that sources this expects
# `set -euo pipefail` to already be in effect in the caller.

# --- logging -----------------------------------------------------------
# Everything goes to stderr so a script's stdout stays reserved for the one
# value (a path, a sha, a JSON blob) a caller might want to capture.

log() {
	printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
}

die() {
	log "ERROR: $*"
	exit 1
}

require_cmd() {
	for cmd in "$@"; do
		command -v "$cmd" >/dev/null 2>&1 || die "required command not found: $cmd"
	done
}

# require_env NAME - fails if the named variable is unset or empty. Never
# echoes the value, so a secret-bearing variable is still safe to pass here.
require_env() {
	for name in "$@"; do
		if [ -z "${!name:-}" ]; then
			die "required environment variable is not set: $name"
		fi
	done
}

# validate_database_url SECRETS_FILE - refuses loudly, naming the variable, if that
# file's DATABASE_URL does not parse as an unambiguous postgres:// DSN (scheme, host,
# port and database all present). Exists because `openssl rand -base64 32` -- the
# obvious way to generate POSTGRES_PASSWORD -- can produce `+`, `/` or `=`, none of
# which are valid unescaped inside a URL's userinfo; a password like `ab/cd` silently
# shifts everything after that `/` out of the host:port and into the path, so the
# container connects to the wrong place (or nothing) instead of failing to parse. Left
# unchecked, that surfaces 90 seconds later as an unexplained health-gate timeout,
# not as a five-second, readable error naming the actual variable at fault. See
# docker/deploy/secrets.env.example for how to generate a URL-safe secret instead.
validate_database_url() {
	secrets_file="$1"
	url=$(grep -m1 '^DATABASE_URL=' "$secrets_file" | cut -d= -f2-)
	[ -n "$url" ] || die "DATABASE_URL is not set in $secrets_file"
	python3 - "$url" <<-'PY' || die "DATABASE_URL in $secrets_file does not parse as a valid postgres:// URL (bad scheme, host, port or database) -- if the password came from base64, regenerate it URL-safe, see docker/deploy/secrets.env.example"
	import sys
	from urllib.parse import urlsplit
	try:
	    u = urlsplit(sys.argv[1])
	    ok = u.scheme in ("postgres", "postgresql") and bool(u.hostname) and u.port is not None and bool((u.path or "").lstrip("/"))
	except ValueError:
	    ok = False
	sys.exit(0 if ok else 1)
	PY
}

# validate_origin SECRETS_FILE - refuses a secrets file whose ORIGIN is missing or empty
# (LOR-1388). Both apps exit at startup without it, so this turns a health-gate timeout into
# a readable refusal before anything is touched. The last assignment wins, as compose reads it.
validate_origin() {
	origin=$(grep '^ORIGIN=' "$1" | tail -n1 | cut -d= -f2- | tr -d '"'"'"' \t\r' || true)
	[ -n "$origin" ] || die "ORIGIN is not set in $1 -- set it to the public URL the stack is served at, e.g. ORIGIN=https://canonry.example.com"
}

# --- atomic symlink flip ------------------------------------------------
# `ln -sfn` alone is not atomic: with an existing destination GNU coreutils
# unlinks it and then creates the new link as two separate syscalls, leaving
# a window where the link is briefly gone. Writing a symlink under a
# temporary name in the same directory and renaming it over the destination
# is atomic (rename(2) on the same filesystem), which is what SPEC.md #12
# means by "flipped atomically".
atomic_symlink() {
	local target link_path tmp_link
	target="$1"
	link_path="$2"
	tmp_link="${link_path}.tmp.$$"
	ln -sfn "$target" "$tmp_link"
	mv -T "$tmp_link" "$link_path"
}

# --- release directory helpers ------------------------------------------

# release_dir BASE SHA -> path
release_dir() {
	printf '%s/releases/%s' "$1" "$2"
}

# current_release BASE -> sha, or empty if no current symlink exists yet
current_release() {
	base="$1"
	if [ -L "$base/current" ]; then
		basename "$(readlink -f "$base/current")"
	fi
}

# --- supersede gate ------------------------------------------------------
# is_superseded_deploy SHA LIVE_COMMIT -> exit 0 if SHA is a strict, proper
# ancestor of LIVE_COMMIT (the commit currently live for this stack) -- a
# deploy that arrived after a newer one already went out, most often a CI
# run for an older commit that got requeued and finished last (issue #228).
# Exit 1 otherwise: a normal forward deploy, an unrelated commit, nothing
# live yet (LIVE_COMMIT empty), or SHA itself already being live. That last
# case is deliberate: git considers a commit its own ancestor, but
# redeploying what is already live is not a backwards deploy, it is how a
# stack gets recreated after someone changes a container by hand, and
# release.sh already has its own guard for that ("release already exists"),
# so this function stays out of its way instead of turning it into a silent
# no-op skip. A LIVE_COMMIT that is not an object in this checkout (a squash-
# merged branch's tip, say, which no longer exists anywhere) is fetched from
# origin once. A fetch that fails for any reason other than the remote not
# having that object (a network blip) is a hard failure, never a guess. If it
# is still missing and the checkout is complete, it is not
# in this history, so the deploy is a normal forward one (exit 1). On a
# shallow checkout a missing commit proves nothing, and, like any other
# `git merge-base --is-ancestor` exit besides 0 or 1, it is a hard failure
# rather than a reason to guess.
is_superseded_deploy() {
	sha="$1"
	live_commit="$2"

	[ -z "$live_commit" ] && return 1
	[ "$sha" = "$live_commit" ] && return 1

	if ! git cat-file -e "${live_commit}^{commit}" 2>/dev/null; then
		fetch_rc=0
		fetch_err=$(GIT_TERMINAL_PROMPT=0 git fetch --quiet origin "$live_commit" 2>&1) || fetch_rc=$?
		if [ "$fetch_rc" -ne 0 ]; then
			case "$fetch_err" in
			*"not our ref"* | *"couldn't find remote ref"* | *"no such remote ref"*) ;;
			*) die "could not fetch live commit $live_commit from origin: $fetch_err" ;;
			esac
		fi
		if ! git cat-file -e "${live_commit}^{commit}" 2>/dev/null \
			&& [ "$(git rev-parse --is-shallow-repository)" = "false" ]; then
			log "live commit $live_commit is not in this repository's history; treating $sha as a forward deploy"
			return 1
		fi
	fi

	git merge-base --is-ancestor "$sha" "$live_commit" && status=0 || status=$?
	case "$status" in
	0) return 0 ;;
	1) return 1 ;;
	*) die "could not determine whether $sha is an ancestor of $live_commit (git merge-base --is-ancestor exited $status) -- checkout may be missing history" ;;
	esac
}

# lock_release DIR - make a release directory and its files read-only, so
# nothing (including this script run again by mistake) can mutate a release
# after it has been published. Reversed by unlock_release before deletion.
# Files get 0550 rather than 0440: a release directory also carries a copy
# of scripts/deploy itself (release.sh copies it in alongside compose.yml),
# and those need their execute bit to still run as systemd ExecStart
# targets. The extra x bit on non-script files (compose.yml, .env) is inert.
lock_release() {
	dir="$1"
	find "$dir" -type f -exec chmod 0550 {} +
	find "$dir" -type d -exec chmod 0550 {} +
}

unlock_release() {
	dir="$1"
	find "$dir" -type d -exec chmod u+w {} +
	find "$dir" -type f -exec chmod u+w {} +
}

# --- apps -----------------------------------------------------------------
# Two apps ship through these scripts, each with its own compose project, its own
# image variable in its compose file and its own base directory. `web` is the product
# (docker/deploy/compose.deploy.yml), `landing` is apps/landing's own stack
# (apps/landing/docker/deploy/compose.deploy.yml). scripts/deploy/apps.json is the
# workflow's view of the same two; these two functions are the scripts' view, and the
# only place that knows the naming.

# app_project_name APP STACK -> the compose project name
app_project_name() {
	case "$1" in
	web) printf 'canonry-%s' "$2" ;;
	landing) printf 'canonry-landing-%s' "$2" ;;
	*) die "unknown app: $1 (expected web or landing)" ;;
	esac
}

# app_image_var APP -> the variable the app's compose file reads its image from
app_image_var() {
	case "$1" in
	web) printf 'WEB_IMAGE' ;;
	landing) printf 'LANDING_IMAGE' ;;
	*) die "unknown app: $1 (expected web or landing)" ;;
	esac
}

# --- compose ------------------------------------------------------------
# Every deploy/rollback invocation of compose goes through this one function
# so the project name (hence the volume names) stays stable
# across releases, while the compose file and its .env come from whichever
# release directory is passed in.
compose_cmd() {
	app="$1"
	stack="$2"
	release="$3"
	shift 3
	docker compose \
		--project-name "$(app_project_name "$app" "$stack")" \
		--project-directory "$release" \
		-f "$release/compose.yml" \
		"$@"
}

# --- postgres major guard ---------------------------------------------------
# A Postgres data directory belongs to the major that initialised it, and a server of
# another major refuses to open it ("database files are incompatible with server").
# Compose finds that out only after it has recreated the container, so a release whose
# image is a different major than the stack's volume holds would replace a healthy
# database with one that crash-loops, hold the old web container waiting on it until the
# health gate gives up, and only then roll back (LOR-1223). The same applies to a rollback
# onto a release from before a move. check_postgres_volume reads both majors up front and
# says no before the flip, the marker or any container is touched.
#
# Every compose file of this repository pins PGDATA to /var/lib/postgresql/data, the path
# every major up to 17 used, so a volume's PG_VERSION is always at its root whatever the
# image's major. (Postgres 18's image defaults to <mount>/18/docker instead, which would
# put a second cluster next to an old one inside the same volume.)

# postgres_image_major IMAGE -> the major of postgres:<major>[.minor][-variant] or of
# pgvector:pg<major>[-variant], else nothing
postgres_image_major() {
	printf '%s\n' "$1" | sed -nE 's#^([^/@]+/)*(postgres:|pgvector:pg)([0-9]+)([.-].*)?$#\3#p'
}

# check_postgres_volume APP STACK RELEASE_DIR
# Returns 0 when the release starts no Postgres, when the data volume does not exist or
# is empty yet (a fresh cluster is initialised at the image's major), or when the volume's
# PG_VERSION is that major. Returns 1, after saying why on stderr, in every other case,
# including the ones where the answer cannot be read: a guard that passes when it cannot
# look is no guard.
check_postgres_volume() {
	local app stack dir config image want volumes existing vol have
	app="$1" stack="$2" dir="$3"

	config=$(compose_cmd "$app" "$stack" "$dir" config --format json) || {
		log "REFUSING: docker compose could not resolve $dir/compose.yml, so the Postgres it starts cannot be checked against the stack's data"
		return 1
	}
	image=$(printf '%s' "$config" | jq -r '.services.postgres.image // empty')
	[ -n "$image" ] || return 0

	want=$(postgres_image_major "$image")
	if [ -z "$want" ]; then
		log "REFUSING: the postgres service's image '$image' does not name a major (postgres:<major> or pgvector:pg<major>), so it cannot be checked against the stack's data"
		return 1
	fi

	volumes=$(printf '%s' "$config" | jq -r '. as $c | [.services.postgres.volumes[]? | select(.type == "volume") | $c.volumes[.source].name] | .[]')
	existing=$(docker volume ls -q) || {
		log "REFUSING: could not list docker volumes, so the Postgres data of stack $stack cannot be checked"
		return 1
	}

	while IFS= read -r vol; do
		[ -n "$vol" ] || continue
		# A here-string and not `printf | grep -q`: grep exits at its first match, printf can
		# then take a SIGPIPE, and under pipefail that reads as "no match", which here would
		# mean "no such volume" and wave a mismatched major through.
		if ! grep -Fxq -- "$vol" <<<"$existing"; then
			log "postgres volume $vol does not exist yet: a fresh PostgreSQL $want cluster will be created in it"
			continue
		fi
		# Read with the release's own image so nothing else has to be pulled, as root and
		# read-only, past the 0700 the postgres user's directory has. Whether the file is
		# there is the question, so a missing one is an empty answer, and a docker failure
		# is not.
		have=$(docker run --rm --entrypoint sh -v "$vol:/pgvol:ro" "$image" -c 'cat /pgvol/PG_VERSION 2>/dev/null || true') || {
			log "REFUSING: could not read PG_VERSION from volume $vol with $image"
			return 1
		}
		have=$(printf '%s' "$have" | tr -d '[:space:]')
		if [ -z "$have" ]; then
			log "postgres volume $vol is empty: a fresh PostgreSQL $want cluster will be created in it"
		elif [ "$have" != "$want" ]; then
			log "REFUSING: stack $stack would start $image on volume $vol, which holds a PostgreSQL $have cluster, and a PostgreSQL $want server cannot open it. Nothing has been changed. Either keep the stack on its current major by putting POSTGRES_MAJOR=$have in its shared/secrets.env, or move its data to $want first (docs/deploy.md, \"Moving a stack to a new Postgres major\")"
			return 1
		else
			log "postgres volume $vol holds PostgreSQL $have, the major of $image"
		fi
	done <<<"$volumes"
}

# --- health gate ----------------------------------------------------------
# poll_health URL EXPECTED_VERSION EXPECTED_COMMIT TIMEOUT_SECONDS INTERVAL_SECONDS
# Prints the last observed /healthz body to stdout on success. A 200 alone is
# not enough: SPEC.md #12 exists because a green curl has served a stale
# build on this box before, so the served version is compared against the
# artifact this run actually built.
#
# `.mail` (#277) is refused the same way. #247's password reset shipped unable
# to send on any stack because the deploy never passed RESEND_API_KEY, and every
# user was told to check their inbox anyway; the release that did that would now
# be rolled back here instead. Only an explicit `false` refuses: a release built
# before /healthz reported the field at all serves no `mail` key, and a rollback
# to one of those has to keep working.
poll_health() {
	url="$1"
	expected_version="$2"
	expected_commit="$3"
	timeout_s="${4:-60}"
	interval_s="${5:-2}"

	deadline=$(($(date +%s) + timeout_s))
	last_body=""
	last_error=""

	while [ "$(date +%s)" -lt "$deadline" ]; do
		if last_body=$(curl -fsS --max-time 5 "$url" 2>/dev/null); then
			served_version=$(printf '%s' "$last_body" | jq -r '.version // empty')
			served_commit=$(printf '%s' "$last_body" | jq -r '.commit // empty')
			served_status=$(printf '%s' "$last_body" | jq -r '.status // empty')
			# `.mail // empty` would read a literal `false` as absent, since jq's
			# alternative operator treats false as empty: `tostring` is what keeps
			# "unconfigured" (false) apart from "not reported by this release" (null).
			served_mail=$(printf '%s' "$last_body" | jq -r '.mail | tostring')

			if [ "$served_status" = "down" ]; then
				last_error="reports status=down"
			elif [ "$served_mail" = "false" ]; then
				last_error="reports mail=false: no mail transport is configured, so password reset and account deletion cannot send (RESEND_API_KEY and MAIL_FROM must reach the web container)"
			elif [ "$served_version" != "$expected_version" ]; then
				last_error="served version '$served_version' does not match built artifact '$expected_version' -- stale build"
			elif [ "$served_commit" != "$expected_commit" ]; then
				last_error="served commit '$served_commit' does not match built artifact '$expected_commit' -- stale build"
			else
				printf '%s\n' "$last_body"
				return 0
			fi
		else
			last_error="request to $url failed"
		fi
		sleep "$interval_s"
	done

	log "health gate failed after ${timeout_s}s: ${last_error:-no response}"
	[ -n "$last_body" ] && log "last response body: $last_body"
	return 1
}

# --- DEPLOYED.json --------------------------------------------------------
# write_deployed_json PATH STACK RELEASE VERSION COMMIT IMAGE DEPLOYED_BY PREVIOUS STATUS [NOTE]
write_deployed_json() {
	# local: these names are also release.sh's own variables, and recovery now runs
	# write_deployed_json before release.sh reads them again.
	local path stack release version commit image deployed_by previous status note
	path="$1" stack="$2" release="$3" version="$4" commit="$5"
	image="$6" deployed_by="$7" previous="$8" status="$9" note="${10:-}"

	jq -n \
		--arg stack "$stack" \
		--arg release "$release" \
		--arg version "$version" \
		--arg commit "$commit" \
		--arg image "$image" \
		--arg deployed_at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
		--arg deployed_by "$deployed_by" \
		--arg previous "$previous" \
		--arg status "$status" \
		--arg note "$note" \
		'{
			stack: $stack,
			release: $release,
			version: $version,
			commit: $commit,
			image: $image,
			deployed_at: $deployed_at,
			deployed_by: $deployed_by,
			previous_release: (if $previous == "" then null else $previous end),
			status: $status,
			note: (if $note == "" then null else $note end)
		}' >"$path.tmp.$$"
	mv -T "$path.tmp.$$" "$path"
}

# --- crash safety ------------------------------------------------------------
# A run killed between the symlink flip and the health gate resolving it (a lost
# SSH session, a runner that died) leaves `current` on a release nobody verified
# while DEPLOYED.json still names the previous one as healthy (LOR-151). The intent
# is written to DEPLOYING.json before the flip and cleared once a gate has
# resolved either way, so a marker found on startup means "the host may be serving
# something DEPLOYED.json does not describe".

# deploy_marker BASE -> path
deploy_marker() {
	printf '%s/DEPLOYING.json' "$1"
}

# write_deploy_marker PATH STACK SHA VERSION IMAGE FROM_RELEASE [KIND]
# KIND is "release" (a new, unverified release dir) or "rollback" (an older
# release that was already confirmed once); recovery only deletes the former.
write_deploy_marker() {
	local path stack sha version image from_release kind
	path="$1" stack="$2" sha="$3" version="$4" image="$5" from_release="$6" kind="${7:-release}"
	jq -n \
		--arg stack "$stack" \
		--arg sha "$sha" \
		--arg version "$version" \
		--arg image "$image" \
		--arg from_release "$from_release" \
		--arg kind "$kind" \
		--arg started_at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
		'{
			kind: $kind,
			stack: $stack,
			sha: $sha,
			version: $version,
			image: $image,
			from_release: (if $from_release == "" then null else $from_release end),
			started_at: $started_at
		}' >"$path.tmp.$$"
	mv -T "$path.tmp.$$" "$path"
}

clear_deploy_marker() {
	rm -f "$(deploy_marker "$1")"
}

# discard_unverified_release BASE KIND TARGET LAST_GOOD LAST_GOOD_PREVIOUS
# The unverified target never passed a gate. Its directory is immutable, so leaving
# it would make a retry of the same sha stop at "already exists"; remove it unless
# DEPLOYED.json vouches for it or the marker is not a plain release (a rollback's
# target was confirmed once, an unknown kind is not ours to delete).
discard_unverified_release() {
	local base kind target last_good previous dir
	base="$1" kind="$2" target="$3" last_good="$4" previous="$5"
	dir="$(release_dir "$base" "$target")"
	if [ "$kind" = "release" ] && [ "$target" != "$last_good" ] && [ "$target" != "$previous" ] && [ -d "$dir" ]; then
		unlock_release "$dir"
		rm -rf "$dir"
		log "removed unverified release $target so the same sha can be redeployed"
	fi
}

# recover_from_crashed_deploy BASE STACK PORT TIMEOUT INTERVAL DEPLOYED_BY [APP]
# A no-op unless a marker from an unfinished run is present. Otherwise flips back
# to the release DEPLOYED.json last confirmed, recreates the containers, and only
# clears the marker once that release answers its own health gate. A recovery that
# fails the gate leaves the marker in place and exits non-zero, so the next run
# tries again instead of building on an unverified host.
recover_from_crashed_deploy() {
	local base stack port timeout interval deployed_by app
	local marker target kind deployed_json last_good last_good_version last_good_commit last_good_image last_good_previous
	base="$1" stack="$2" port="$3" timeout="$4" interval="$5" deployed_by="$6" app="${7:-web}"
	marker="$(deploy_marker "$base")"
	[ -f "$marker" ] || return 0

	log "found $marker from an unfinished previous run (it died between the symlink flip and the health gate), recovering before continuing"
	target=$(jq -er '.sha | select(type == "string" and length > 0)' "$marker" 2>/dev/null) \
		|| die "$marker is not a valid deploy marker (unreadable JSON or no sha) -- check what is serving on the host, then delete $marker by hand"
	kind=$(jq -r '.kind // "unknown"' "$marker")
	deployed_json="$base/DEPLOYED.json"

	# Nothing was ever confirmed on this stack (the killed run was its first deploy):
	# there is nothing to recover to, and the unverified target would otherwise block
	# every later run. Drop it and let the new deploy replace whatever is running.
	if [ ! -f "$deployed_json" ]; then
		log "no $deployed_json, so no release was ever confirmed for stack $stack; discarding the unverified target and continuing"
		discard_unverified_release "$base" "$kind" "$target" "" ""
		rm -f "$marker"
		return 0
	fi

	last_good=$(jq -r '.release // empty' "$deployed_json")
	last_good_version=$(jq -r '.version // empty' "$deployed_json")
	last_good_commit=$(jq -r '.commit // empty' "$deployed_json")
	last_good_image=$(jq -r '.image // empty' "$deployed_json")
	last_good_previous=$(jq -r '.previous_release // empty' "$deployed_json")
	[ -n "$last_good" ] || die "crash marker present but $deployed_json has no release recorded -- inspect $base manually"
	[ -d "$(release_dir "$base" "$last_good")" ] || die "crash marker present but last confirmed release $last_good is gone from $base/releases -- inspect manually"

	# A stack moved to another Postgres major since that release shipped cannot take it back
	# (LOR-1223): its old image would take the new data's database down. Nothing is changed,
	# and the marker stays so the stack is not mistaken for a settled one.
	check_postgres_volume "$app" "$stack" "$(release_dir "$base" "$last_good")" \
		|| die "crash marker present but last confirmed release $last_good cannot be put back: its Postgres major does not match the stack's data volume. Marker kept; look at what is serving, decide by hand, then delete $marker"

	log "recovering stack $stack to last confirmed release $last_good ($last_good_version)"
	atomic_symlink "releases/$last_good" "$base/current"
	compose_cmd "$app" "$stack" "$base/current" up -d --remove-orphans || log "recovery compose up failed -- inspect $base manually"

	if poll_health "http://127.0.0.1:${port}/healthz" "$last_good_version" "$last_good_commit" "$timeout" "$interval" >/dev/null; then
		log "recovery complete: stack $stack confirmed serving $last_good ($last_good_version)"
		write_deployed_json "$deployed_json" "$stack" "$last_good" "$last_good_version" "$last_good_commit" \
			"$last_good_image" "$deployed_by" "$last_good_previous" "healthy" "auto-recovered from a run that died between the flip and the health gate"
		discard_unverified_release "$base" "$kind" "$target" "$last_good" "$last_good_previous"
		rm -f "$marker"
		return 0
	fi
	die "recovery to $last_good did not pass the health gate -- marker kept, inspect $base manually"
}

# --- backup run status ----------------------------------------------------
# record_backup_status DIR NAME SUCCESS MESSAGE [EXTRA_JSON]
# Writes DIR/NAME-last-run.json, overwriting the previous run's record. This
# is the "recorded where a failure is visible" half of the backup jobs
# (SPEC.md #12, #98): it exists independently of systemd's own journal so a
# dashboard or a human `cat`-ing the file sees the outcome without needing
# journalctl access, and it is written on both success and failure -- a
# missing or stale file is itself a signal something stopped running.
record_backup_status() {
	dir="$1" name="$2" success="$3" message="$4" extra="${5:-null}"
	mkdir -p "$dir"
	jq -n \
		--arg name "$name" \
		--argjson success "$success" \
		--arg message "$message" \
		--arg recorded_at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
		--argjson extra "$extra" \
		'{name: $name, success: $success, message: $message, recorded_at: $recorded_at} * ($extra // {})' \
		>"$dir/$name-last-run.json.tmp.$$"
	mv -T "$dir/$name-last-run.json.tmp.$$" "$dir/$name-last-run.json"
}

# --- dead man's switch ----------------------------------------------------
# healthchecks_ping
# Pings this unit's healthchecks.io check to say the run succeeded (issue
# #118). The `OnFailure=` handler owns the failure ping, so this function only
# ever reports success: one owner per outcome, rather than two places racing to
# describe the same run.
#
# Why a ping at all, when record_backup_status already writes the outcome to
# disk and a failure already reaches the journal: neither of those catches the
# case that actually worries me, which is the timer never firing. A file that
# stopped being updated and a journal with nothing in it look exactly like a
# quiet week. An external check that expects to hear from us every day is the
# only thing that notices silence.
#
# Both values come from the environment rather than from arguments, because the
# unit file is where the mapping from stack to check belongs (`%i` writes it)
# and the key is a secret that has no business in an ExecStart line visible to
# `ps` and to `systemctl cat`. HEALTHCHECKS_PING_KEY comes from
# /etc/canonry/backup-alert.env, HEALTHCHECKS_SLUG from the unit's own
# Environment=.
#
# Absent key means no ping and no noise: a box that has not been wired up yet
# is a normal state, and the units predate this. Absent slug with a key present
# is a misconfiguration and says so, because that is the shape that would make
# a check sit there going green on nothing.
healthchecks_ping() {
	if [ -z "${HEALTHCHECKS_PING_KEY:-}" ]; then
		return 0
	fi
	if [ -z "${HEALTHCHECKS_SLUG:-}" ]; then
		log "HEALTHCHECKS_PING_KEY is set but HEALTHCHECKS_SLUG is not: no success ping sent"
		return 0
	fi
	# --retry, because a backup that worked must not be reported as missing over
	# one lost packet, and --max-time so a hung endpoint cannot hold the unit
	# open. A failed ping is logged and never fatal: the backup already
	# succeeded, and turning a monitoring hiccup into a failed unit would page
	# somebody about the wrong thing.
	if ! curl -fsS --retry 3 --retry-connrefused --max-time 15 \
		"https://hc-ping.com/${HEALTHCHECKS_PING_KEY}/${HEALTHCHECKS_SLUG}" >/dev/null 2>&1; then
		log "healthchecks ping failed for ${HEALTHCHECKS_SLUG} (the backup itself succeeded)"
	fi
}
