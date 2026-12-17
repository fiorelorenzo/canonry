/**
 * SPEC.md §14 and decision F5 (docs/design/DECISIONS.md): the DB layer behind the staff-only
 * metrics admin surface. Four functions, one per issue:
 *
 * - #100 accept rate: raw `proposal` rows, so the admin route can hand them to
 *   @canonry/eval's `acceptRate`/`acceptRateByGroup` rather than a second definition of
 *   "accepted over decided" that could drift from the one the harness already scores
 *   prompt and model changes against. Carries `proposal.locale` (issue #128) so the same
 *   two functions can also break the rate out by interface language, next to kind/model.
 * - #101 time to first accepted proposal: one row per import job with the delta to that
 *   job's first accepted proposal, or null if it has none yet - a distribution, not a
 *   single averaged number, because SPEC §14 worries about the slow outlier, which an
 *   average would hide.
 * - #102 warm hit rate: consumed over generated `warm_artifact` rows, per universe, which
 *   @canonry/warm's radius governor (radius.ts) reads to decide ring 1 vs ring 2.
 * - #103 canon entropy: entries created while no session was running (prep) versus
 *   entries updated in the window right after a session ended, per universe.
 *
 * Every function here is honest about an empty database: a fresh install returns null
 * rates and empty arrays, never a 0% that would misread as "the copilot failed" when
 * nothing has been proposed at all.
 */
import { isRuleFlagEvidence } from '@canonry/canon';
import { and, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import type { ProposalKind, ProposalOutcome, ProposalTrigger } from '../schema/enums.js';
import { proposal } from '../schema/proposal.js';
import { importJob } from '../schema/source.js';
import { warmArtifact } from '../schema/table.js';

// ---------------------------------------------------------------------------------------
// #100: accept rate of propagation proposals, by kind and model, over time
// ---------------------------------------------------------------------------------------

export interface ProposalOutcomeMetricRow {
	outcome: ProposalOutcome;
	kind: ProposalKind;
	/** LOR-1313: which mode of the product wrote it (`tool` for a propose tool's call) and who
	 * (`proposal.origin`), so a panel can cut the rate by either. */
	trigger: ProposalTrigger;
	origin: string;
	modelId: string | null;
	createdAt: Date;
	/** SPEC.md §17 "instrumented per locale" (issue #128): the interface locale
	 * `proposal.locale` recorded the proposal's speech in, so the admin panel can break
	 * accept rate out by interface language through the same `@canonry/eval` function it
	 * already uses for kind/model, rather than a second definition of the rate. Null for
	 * proposals written before issue #124 - the panel reads that as "not recorded", never
	 * folded into either locale's count. */
	locale: string | null;
}

/** Default window for the accept-rate panel: wide enough that a slow week does not read
 * as "nothing is happening" (the F5 artifact's own mock used 30d; 90d gives three months
 * of weekly buckets to actually show a trend in). Callers that want all-time pass 0. */
export const ACCEPT_RATE_DEFAULT_WINDOW_DAYS = 90;

/**
 * Every proposal in the window, unfiltered by outcome - pending and superseded rows still
 * matter to `acceptRate`'s produced/decided counts (packages/eval/src/propagation/accept-rate.ts),
 * so trimming them here would just move the drift the accept-rate module's own doc comment
 * warns about one layer earlier. `sinceDays: 0` means all time. `universeId` is an escape
 * hatch for a single-universe view (and for test isolation); the admin panel itself leaves
 * it unset, since decision F5 puts this metric on a staff surface with no per-universe
 * scoping requirement in issue #100, unlike #101 and #103.
 *
 * LOR-1313: the rate is Canonry's own copilot's. A proposal an assistant a GM connected over MCP
 * filed (`origin` `mcp:<client>`) was drafted by that assistant's model, outside Canonry, and a GM
 * rejecting it says nothing about whether the Loremaster's proposals are any good, so those are
 * left out unless the caller asks for them (`includeExternal`), which a panel that breaks the rate
 * out by origin does. A tool call that is the Loremaster's own, or an import's or a session's,
 * stays in.
 */
export async function proposalOutcomesForMetrics(
	db: Db,
	opts?: { sinceDays?: number; universeId?: string; includeExternal?: boolean }
): Promise<ProposalOutcomeMetricRow[]> {
	const sinceDays = opts?.sinceDays ?? ACCEPT_RATE_DEFAULT_WINDOW_DAYS;
	const cutoff = sinceDays > 0 ? new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000) : null;
	const conditions = [
		// The accept rate is about what a model proposed. A predicate a GM wrote on the
		// relations page (LOR-1231) goes through the same queue and is `human`, so counting it
		// would raise the rate by every one the GM accepts of their own.
		eq(proposal.authorKind, 'ai_accepted'),
		...(opts?.includeExternal ? [] : [sql`${proposal.origin} not like 'mcp:%'`]),
		...(cutoff ? [gte(proposal.createdAt, cutoff)] : []),
		...(opts?.universeId ? [eq(proposal.universeId, opts.universeId)] : [])
	];
	const rows = await db
		.select({
			outcome: proposal.outcome,
			kind: proposal.kind,
			trigger: proposal.trigger,
			origin: proposal.origin,
			modelId: proposal.modelId,
			createdAt: proposal.createdAt,
			locale: proposal.locale
		})
		.from(proposal)
		.where(conditions.length > 0 ? and(...conditions) : undefined)
		.orderBy(proposal.createdAt);
	return rows;
}

// ---------------------------------------------------------------------------------------
// #101: time from import to first accepted proposal, per universe, as a distribution
// ---------------------------------------------------------------------------------------

export interface ImportFirstAcceptRow {
	importJobId: string;
	universeId: string;
	universeName: string;
	importCreatedAt: Date;
	/** Null when nothing from this import has been accepted yet - the honest "still
	 * waiting" state, never folded into a median as if it were instant. */
	firstAcceptedAt: Date | null;
	secondsToFirstAccept: number | null;
}

/**
 * One row per `import_job`, joined to the earliest `decided_at` among that job's accepted
 * proposals. There is no `import_job_id` column on `proposal` (import candidates land in
 * `proposal_plan`/`proposal` with `trigger = 'import'` and no back-reference - see
 * `packages/import/src/job-runner.ts`'s `materializeDocumentProposals`), so the join is by
 * time window instead: everything with `trigger = 'import'` created between this job's
 * `created_at` and the next import job's `created_at` for the same universe (or now, for
 * the most recent job) is attributed to this run. Two concurrent imports on the same
 * universe would blur into each other under this scheme, but SPEC §6.7's queue already
 * rules that out - one import runs at a time per universe.
 *
 * `seconds_to_first_accept` measures from the job's `created_at` (when the GM started the
 * upload), not `finished_at`, on purpose: the GM's own clock starts the moment they act,
 * and AGENTS.md's "the product loses to Obsidian if first value takes an hour" is about
 * that whole wait, extraction time included.
 */
export async function importsToFirstAcceptedProposal(
	db: Db,
	opts?: { universeId?: string }
): Promise<ImportFirstAcceptRow[]> {
	const rows = await db.execute<{
		import_job_id: string;
		universe_id: string;
		universe_name: string;
		import_created_at: string;
		first_accepted_at: string | null;
		seconds_to_first_accept: string | null;
	}>(sql`
		with job_windows as (
			select
				id as import_job_id,
				universe_id,
				created_at as import_created_at,
				lead(created_at) over (partition by universe_id order by created_at) as next_import_created_at
			from ${importJob}
			${opts?.universeId ? sql`where universe_id = ${opts.universeId}::uuid` : sql``}
		)
		select
			jw.import_job_id,
			jw.universe_id,
			u.name as universe_name,
			jw.import_created_at,
			min(p.decided_at) as first_accepted_at,
			extract(epoch from (min(p.decided_at) - jw.import_created_at)) as seconds_to_first_accept
		from job_windows jw
		join universe u on u.id = jw.universe_id
		left join ${proposal} p
			on p.universe_id = jw.universe_id
			and p.trigger = 'import'
			and p.outcome = 'accepted'
			and p.created_at >= jw.import_created_at
			and (jw.next_import_created_at is null or p.created_at < jw.next_import_created_at)
		group by jw.import_job_id, jw.universe_id, u.name, jw.import_created_at
		order by jw.import_created_at desc
	`);

	return rows.map((row) => ({
		importJobId: row.import_job_id,
		universeId: row.universe_id,
		universeName: row.universe_name,
		importCreatedAt: new Date(row.import_created_at),
		firstAcceptedAt: row.first_accepted_at ? new Date(row.first_accepted_at) : null,
		secondsToFirstAccept:
			row.seconds_to_first_accept === null ? null : Number(row.seconds_to_first_accept)
	}));
}

// ---------------------------------------------------------------------------------------
// #102: warm hit rate (consumed over generated), which governs the warm radius
// ---------------------------------------------------------------------------------------

export interface WarmHitRateRow {
	consumed: number;
	generated: number;
	/** Null when nothing has been generated yet for this universe - no hit rate exists,
	 * rather than a 0% that would read as "warming never gets used". */
	hitRate: number | null;
}

/** SPEC §14 point 3: "warm hit rate: consumed artifacts over generated ones." `generated`
 * is the row count of `warm_artifact` (one row per generation, per its own schema comment
 * in packages/db/src/schema/table.ts); `consumed` sums `consumed_count`, the per-row
 * counter `recordConsumption` increments each time a GM actually uses a warmed artifact
 * at the table. Consumed can exceed generated (the same brief read twice both count), so
 * the rate is not capped at 1 - a healthy universe can run above 100%. */
export async function warmHitRate(db: Db, universeId: string): Promise<WarmHitRateRow> {
	const [row] = await db
		.select({
			consumed: sql<number>`coalesce(sum(${warmArtifact.consumedCount}), 0)::int`,
			generated: sql<number>`count(*)::int`
		})
		.from(warmArtifact)
		.where(eq(warmArtifact.universeId, universeId));

	const consumed = row?.consumed ?? 0;
	const generated = row?.generated ?? 0;
	return { consumed, generated, hitRate: generated === 0 ? null : consumed / generated };
}

// ---------------------------------------------------------------------------------------
// #103: entries updated after a session versus entries created in prep, per universe
// ---------------------------------------------------------------------------------------

export interface SessionEntropyRow {
	universeId: string;
	universeName: string;
	entriesCreatedInPrep: number;
	entriesUpdatedAfterSession: number;
}

/** How long after a session ends an entry update still counts as a reaction to that
 * session, rather than ordinary prep for whatever comes next. A week comfortably covers
 * "wrote up the session the next morning" without stretching into unrelated later work. */
export const DEBRIEF_WINDOW_HOURS = 7 * 24;

/**
 * The entropy metric SPEC §14 point 4 calls out: "the one that says whether canon entropy
 * was actually solved or whether we just built another place to write things down."
 *
 * `entries_created_in_prep`: entities whose `created_at` falls outside every
 * `session_context` window for the universe (a window is `[started_at, coalesce(ended_at,
 * now())]`) - created while nobody was at the table, which is prep by elimination.
 *
 * `entries_updated_after_session`: entities with at least one revision carrying a
 * `parent_revision_id` (an edit of existing content, not the entity's first-ever revision
 * - every creation path in this codebase, `acceptProposal`'s create/draft_entity branch
 * and the manual edit route alike, leaves the first revision's parent null) whose
 * `created_at` falls inside `DEBRIEF_WINDOW_HOURS` after some session's `ended_at`.
 * `count(distinct entity_id)` so an entity edited three times in the debrief window still
 * counts once, matching "entries updated", not "edits made".
 */
export async function sessionEntropyMetrics(db: Db): Promise<SessionEntropyRow[]> {
	const rows = await db.execute<{
		universe_id: string;
		universe_name: string;
		entries_created_in_prep: string;
		entries_updated_after_session: string;
	}>(sql`
		select
			u.id as universe_id,
			u.name as universe_name,
			(
				select count(*)
				from entity e
				where e.universe_id = u.id
				and not exists (
					select 1 from session_context sc
					where sc.universe_id = u.id
					and e.created_at >= sc.started_at
					and e.created_at <= coalesce(sc.ended_at, now())
				)
			) as entries_created_in_prep,
			(
				select count(distinct r.entity_id)
				from revision r
				where r.universe_id = u.id
				and r.parent_revision_id is not null
				and exists (
					select 1 from session_context sc
					where sc.universe_id = u.id
					and sc.ended_at is not null
					and r.created_at > sc.ended_at
					and r.created_at <= sc.ended_at + (${DEBRIEF_WINDOW_HOURS} || ' hours')::interval
				)
			) as entries_updated_after_session
		from universe u
		order by u.name asc
	`);

	return rows.map((row) => ({
		universeId: row.universe_id,
		universeName: row.universe_name,
		entriesCreatedInPrep: Number(row.entries_created_in_prep),
		entriesUpdatedAfterSession: Number(row.entries_updated_after_session)
	}));
}

// ---------------------------------------------------------------------------------------
// #278: audit flags by their position in the run that produced them
// ---------------------------------------------------------------------------------------

export interface AuditFlagOutcomeRow {
	outcome: ProposalOutcome;
	/** Zero-based position of the flag inside its own plan (`proposal.rank`, which
	 * `runAudit` sets from the order the pairs were judged in). Position 0 is the flag the
	 * plan's own summary sentence is written about. */
	position: number;
	createdAt: Date;
}

/**
 * Every audit flag ever written, with the position it held in its run. `AUDIT_PAIR_CAP` in
 * `packages/copilot/src/audit.ts` bounds that position at five, and five is a reading of
 * SPEC.md §5.2's "a handful" rather than a measurement (issue #278). The measurable half of
 * the question - whether the search even finds five pairs - is answered by
 * `packages/bench`'s `audit-pairs`. This is the other half: whether a GM's willingness to
 * look at a flag falls off with its position, which no amount of offline measurement can
 * produce and only real use can.
 *
 * `kind = 'flag'` and `trigger = 'audit'` is the filter (LOR-1306: the rules raise flags as
 * well, measured apart by `ruleFlagOutcomes`), and a flag
 * is the only proposal kind with no accept path at all (`acceptProposal` refuses it), so
 * the rate worth reading here is **dismissals over flags produced**, not accepted over
 * decided. `@canonry/eval`'s `acceptRateByGroup` still computes it, from `rejected` and
 * `produced` rather than from its `acceptRate` field, which is structurally null or zero
 * for this kind and would misread as "the GM rejects everything".
 */
export async function auditFlagOutcomes(
	db: Db,
	opts?: { sinceDays?: number; universeId?: string }
): Promise<AuditFlagOutcomeRow[]> {
	const sinceDays = opts?.sinceDays ?? ACCEPT_RATE_DEFAULT_WINDOW_DAYS;
	const cutoff = sinceDays > 0 ? new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000) : null;
	const conditions = [
		eq(proposal.kind, 'flag'),
		// LOR-1306: the rules raise flags too, with no plan and no position; this is the audit's.
		eq(proposal.trigger, 'audit'),
		...(cutoff ? [gte(proposal.createdAt, cutoff)] : []),
		...(opts?.universeId ? [eq(proposal.universeId, opts.universeId)] : [])
	];
	const rows = await db
		.select({
			outcome: proposal.outcome,
			position: proposal.rank,
			createdAt: proposal.createdAt
		})
		.from(proposal)
		.where(and(...conditions))
		.orderBy(proposal.createdAt);
	return rows;
}

export interface RuleFlagOutcomeRow {
	outcome: ProposalOutcome;
	/** Which rule raised it (`functional_overlap`, `two_places`, `acts_after_end`, `domain_range`). */
	rule: string;
	/** What each claim the flag stands on was written by (`gm`, `proposal`, `import`, `reading`,
	 * `session`), one entry per claim: the dismiss rate is reported split by premise source,
	 * because a flag that stands on a reading is the one the GM is likeliest to answer with "the
	 * reading is wrong". */
	premiseSources: string[];
	/** `reading_wrong` when the GM answered by correcting a reading, otherwise null. */
	rejectReason: string | null;
	createdAt: Date;
}

/**
 * Every constraint flag the rules raised (LOR-1306), with what it stood on and how it ended.
 * `rejected` is the GM dismissing it (or correcting a reading, `rejectReason`), `superseded` is a
 * claim changing so that the rule no longer raised it, and `pending` is still open. The design's
 * "rule-flag dismiss rate against model-flag dismiss rate" is `rejected` over flags produced here
 * against `auditFlagOutcomes`' the same way, split by `premiseSources`.
 */
export async function ruleFlagOutcomes(
	db: Db,
	opts?: { sinceDays?: number; universeId?: string }
): Promise<RuleFlagOutcomeRow[]> {
	const sinceDays = opts?.sinceDays ?? ACCEPT_RATE_DEFAULT_WINDOW_DAYS;
	const cutoff = sinceDays > 0 ? new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000) : null;
	const rows = await db
		.select({
			outcome: proposal.outcome,
			evidence: proposal.evidence,
			rejectReason: proposal.rejectReason,
			createdAt: proposal.createdAt
		})
		.from(proposal)
		.where(
			and(
				eq(proposal.kind, 'flag'),
				eq(proposal.trigger, 'rules'),
				...(cutoff ? [gte(proposal.createdAt, cutoff)] : []),
				...(opts?.universeId ? [eq(proposal.universeId, opts.universeId)] : [])
			)
		)
		.orderBy(proposal.createdAt);
	return rows.flatMap((row) =>
		isRuleFlagEvidence(row.evidence)
			? [
					{
						outcome: row.outcome,
						rule: row.evidence.rule,
						premiseSources: row.evidence.claims.map((c) => c.sourceKind),
						rejectReason: row.rejectReason,
						createdAt: row.createdAt
					}
				]
			: []
	);
}
