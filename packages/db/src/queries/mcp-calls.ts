// LOR-1315: the usage record of tool calls made over `/mcp` (`mcp_call`) and the admission the
// per-connection rate limit makes against it. See the table's comment for what it holds and what
// it never does: no canon text.
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import type { McpCallOutcome } from '../schema/enums.js';
import { mcpCall } from '../schema/oauth.js';

export interface McpCallLimits {
	windowSeconds: number;
	/** Calls of any tool in the window. */
	callsPerWindow: number;
	/** Calls of the tools in `scopedTools` in the window (these count in the figure above too). */
	scopedPerWindow: number;
	scopedTools: readonly string[];
}

export interface McpAdmission {
	userId: string;
	clientId: string;
	clientName: string | null;
	tool: string;
	limits: McpCallLimits;
}

export type McpAdmitted =
	| { admitted: true; id: string }
	| {
			admitted: false;
			/** Which budget was spent. */
			limit: 'calls' | 'scoped';
			/** Seconds until the oldest call that counts leaves the window. */
			retryAfterSeconds: number;
	  };

/**
 * Decides whether a connection (a user and the client they connected) may make a call now, and
 * if it may, records the call as `in_flight` in the same step.
 *
 * **The decision and the record are one atomic step, or the limit is a suggestion.** A count read
 * and then a row written later lets a burst of parallel calls all read the same count and all go
 * through (100 parallel proposals filed 100 proposals when it was built that way). Here a
 * transaction takes `pg_advisory_xact_lock` on the connection, counts, and inserts, so the second
 * call of a burst waits for the first's row and counts it: the limit holds exactly, whatever the
 * concurrency and however many replicas there are. The lock is per connection, so one
 * connection's burst never queues another's.
 *
 * What counts is every row of the connection in the window, `in_flight` ones included (a call
 * counts from the moment it is admitted). A call turned away writes nothing: a flood the limiter
 * refuses cannot grow the table the limiter scans. The clock is the database's, on both sides.
 */
export async function admitMcpCall(db: Db, input: McpAdmission): Promise<McpAdmitted> {
	const { limits } = input;
	return db.transaction(async (tx) => {
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtextextended(${`mcp_call:${input.userId}:${input.clientId}`}, 0))`
		);
		const inScope =
			limits.scopedTools.length > 0
				? sql`${mcpCall.tool} in (${sql.join(
						limits.scopedTools.map((tool) => sql`${tool}`),
						sql`, `
					)})`
				: sql`false`;
		const retryAfter = (oldest: ReturnType<typeof sql>) =>
			sql<
				number | null
			>`extract(epoch from (${oldest} + make_interval(secs => ${limits.windowSeconds}) - now()))::float8`;
		const [window] = await tx
			.select({
				total: sql<number>`count(*)::int`,
				totalRetryAfter: retryAfter(sql`min(${mcpCall.createdAt})`),
				scoped: sql<number>`(count(*) filter (where ${inScope}))::int`,
				scopedRetryAfter: retryAfter(sql`min(${mcpCall.createdAt}) filter (where ${inScope})`)
			})
			.from(mcpCall)
			.where(
				and(
					eq(mcpCall.userId, input.userId),
					eq(mcpCall.clientId, input.clientId),
					gt(mcpCall.createdAt, sql`now() - make_interval(secs => ${limits.windowSeconds})`)
				)
			);
		const proposes = limits.scopedTools.includes(input.tool);
		const spent =
			(window?.total ?? 0) >= limits.callsPerWindow
				? ({ limit: 'calls', after: window?.totalRetryAfter } as const)
				: proposes && (window?.scoped ?? 0) >= limits.scopedPerWindow
					? ({ limit: 'scoped', after: window?.scopedRetryAfter } as const)
					: null;
		if (spent) {
			return {
				admitted: false,
				limit: spent.limit,
				retryAfterSeconds: Math.max(1, Math.ceil(spent.after ?? limits.windowSeconds))
			};
		}
		const [row] = await tx
			.insert(mcpCall)
			.values({
				userId: input.userId,
				clientId: input.clientId,
				clientName: input.clientName,
				tool: input.tool
			})
			.returning({ id: mcpCall.id });
		if (!row) throw new Error('admitMcpCall: insert did not return a row');
		return { admitted: true, id: row.id };
	});
}

/** How long a call's record is kept (LOR-1390); the privacy page states the same figure. */
export const MCP_CALL_RETENTION_DAYS = 90;

/** Deletes the records older than that, by the database's clock. */
export async function pruneMcpCalls(db: Db): Promise<void> {
	await db
		.delete(mcpCall)
		.where(lt(mcpCall.createdAt, sql`now() - make_interval(days => ${MCP_CALL_RETENTION_DAYS})`));
}

/** Ends an admitted call: how it ended, in which universe (null when it never reached one), and
 * how long it took. One of a closed list of outcomes and error codes; never a message. */
export async function finishMcpCall(
	db: Db,
	id: string,
	result: {
		universeId: string | null;
		outcome: Exclude<McpCallOutcome, 'in_flight'>;
		errorCode: string | null;
		durationMs: number;
	}
): Promise<void> {
	await db
		.update(mcpCall)
		.set({
			universeId: result.universeId,
			outcome: result.outcome,
			errorCode: result.errorCode,
			durationMs: Math.max(0, Math.round(result.durationMs))
		})
		.where(eq(mcpCall.id, id));
}
