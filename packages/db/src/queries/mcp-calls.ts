// LOR-1315: the usage record of tool calls made over `/mcp` (`mcp_call`) and the read the
// per-connection rate limit makes of it. See the table's comment for what it holds and what it
// never does: no canon text.
import { and, eq, gt, ne, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import type { McpCallOutcome } from '../schema/enums.js';
import { mcpCall } from '../schema/oauth.js';

export interface McpCallRecord {
	userId: string;
	clientId: string;
	clientName: string | null;
	/** Null for a call refused before a universe was resolved. */
	universeId: string | null;
	tool: string;
	outcome: McpCallOutcome;
	/** One of a closed list (a `ToolErrorCode`, or the endpoint's own refusal code); never a message. */
	errorCode: string | null;
	durationMs: number;
}

export async function recordMcpCall(db: Db, call: McpCallRecord): Promise<void> {
	await db
		.insert(mcpCall)
		.values({ ...call, durationMs: Math.max(0, Math.round(call.durationMs)) });
}

export interface McpCallWindow {
	/** Calls by this connection in the window, however they ended, except those the limit itself
	 * turned away (counting those would keep a client that is told to back off locked out for as
	 * long as it keeps trying). */
	total: number;
	/** Seconds until the oldest of them leaves the window; null when there are none. */
	totalRetryAfter: number | null;
	/** The same two, for the calls whose tool is in `scopedTools`. */
	scoped: number;
	scopedRetryAfter: number | null;
}

/**
 * What one connection (a user and the client they connected) has called in the last
 * `windowSeconds`, read from the usage record itself, with the database's own clock on both sides.
 * One indexed read (`mcp_call_connection_created_idx`). A call is counted once it has been
 * recorded, which is when it finished, so calls in flight are not in the count: the limit holds a
 * sequential loop to its budget exactly and a burst of parallel calls to it plus the burst.
 */
export async function mcpCallWindow(
	db: Db,
	input: {
		userId: string;
		clientId: string;
		windowSeconds: number;
		scopedTools: readonly string[];
	}
): Promise<McpCallWindow> {
	const age = sql`now() - make_interval(secs => ${input.windowSeconds})`;
	const inScope =
		input.scopedTools.length > 0
			? sql`${mcpCall.tool} in (${sql.join(
					input.scopedTools.map((tool) => sql`${tool}`),
					sql`, `
				)})`
			: sql`false`;
	const retryAfter = (oldest: ReturnType<typeof sql>) =>
		sql<
			number | null
		>`extract(epoch from (${oldest} + make_interval(secs => ${input.windowSeconds}) - now()))::float8`;
	const [row] = await db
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
				gt(mcpCall.createdAt, age),
				ne(mcpCall.outcome, 'rate_limited')
			)
		);
	return {
		total: row?.total ?? 0,
		totalRetryAfter: row?.totalRetryAfter ?? null,
		scoped: row?.scoped ?? 0,
		scopedRetryAfter: row?.scopedRetryAfter ?? null
	};
}
