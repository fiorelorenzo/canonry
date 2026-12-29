// LOR-1246: which universes an assistant connected over MCP reaches. A token only proves who
// the user is, which client holds it and which scopes they accepted; this is where it meets a
// universe, and it is read on every request, so a change here takes effect at once.
//
// What counts as grantable is deliberately narrower than "may see": only the owner of a
// universe can connect an assistant to it. Whatever an assistant reads goes to that
// assistant's provider under the owner's own terms with it (design, guardrail 5), and an
// editor or a viewer cannot give that consent for somebody else's world. The same rule is
// applied when a grant is written and again each time one is read, so an owner who is
// demoted, or a universe that changes hands, stops being reachable without anybody cleaning up.
//
// LOR-1250: a universe also has its own switch (`universe.assistants_allowed`, off until the
// owner turns it on). No grant is written while it is off, and the grants a world already had
// are kept but carry the flag, so the reader refuses them until it is on again.
import { and, eq, inArray, max, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { isMcpScope, type McpScope } from '../mcp-scopes.js';
import { user } from '../schema/auth.js';
import {
	mcpCall,
	mcpGrant,
	oauthAccessToken,
	oauthClient,
	oauthConsent,
	oauthRefreshToken
} from '../schema/oauth.js';
import { universe, universeMember } from '../schema/universe.js';

export class McpGrantError extends Error {
	constructor(
		readonly code: 'no_universe' | 'no_scope' | 'unknown_scope' | 'not_owner' | 'assistants_off',
		message: string
	) {
		super(message);
		this.name = 'McpGrantError';
	}
}

export interface GrantableUniverse {
	id: string;
	slug: string;
	name: string;
	/** The world's own switch: an assistant can only be connected while it is on. */
	assistantsAllowed: boolean;
}

/** The universes `userId` owns: the recorded owner, or a `universe_member` row with the
 * owner role (the same two readings `universeAccessBySlug` gives "owner"). By name. Those with
 * assistants switched off are included, so the consent page can say why it cannot offer them. */
export async function universesGrantableToAssistants(
	db: Db,
	userId: string
): Promise<GrantableUniverse[]> {
	return db
		.select({
			id: universe.id,
			slug: universe.slug,
			name: universe.name,
			assistantsAllowed: universe.assistantsAllowed
		})
		.from(universe)
		.where(ownedBy(db, userId))
		.orderBy(universe.name);
}

/** `userId` is one user, or the column naming a user in the row being read. */
function ownedBy(db: Pick<Db, 'select'>, userId: string | typeof mcpGrant.userId) {
	return sql`(${universe.ownerUserId} = ${userId} or ${universe.id} in (${db
		.select({ id: universeMember.universeId })
		.from(universeMember)
		.where(and(eq(universeMember.userId, userId), eq(universeMember.role, 'owner')))}))`;
}

export interface ReplaceMcpGrantsInput {
	userId: string;
	/** The OAuth client's own id: for a Client ID Metadata Document client, its URL. */
	clientId: string;
	universeIds: readonly string[];
	scopes: readonly string[];
}

/**
 * Records what `userId` chose on the consent page: the client reaches exactly these
 * universes with exactly these scopes, and no others. It replaces the client's earlier
 * grants for this user rather than adding to them, because a second authorization is the
 * user restating the whole choice (the consent page always starts from nothing ticked), and
 * a grant that survived being left out of it would be an access nobody can see any more.
 *
 * Refuses an empty selection, a scope that is not in `MCP_SCOPES`, a universe the user does
 * not own and one with assistants switched off, and writes nothing in any of those cases.
 */
export async function replaceMcpGrants(db: Db, input: ReplaceMcpGrantsInput): Promise<void> {
	const universeIds = [...new Set(input.universeIds)];
	const scopes = [...new Set(input.scopes)];
	if (universeIds.length === 0)
		throw new McpGrantError('no_universe', 'choose at least one universe');
	if (scopes.length === 0) throw new McpGrantError('no_scope', 'choose at least one scope');
	const unknownScope = scopes.find((scope) => !isMcpScope(scope));
	if (unknownScope)
		throw new McpGrantError('unknown_scope', `"${unknownScope}" is not an MCP scope`);

	await db.transaction(async (tx) => {
		const owned = await tx
			.select({ id: universe.id, assistantsAllowed: universe.assistantsAllowed })
			.from(universe)
			.where(and(inArray(universe.id, universeIds), ownedBy(tx, input.userId)));
		const allowed = new Map(owned.map((row) => [row.id, row.assistantsAllowed]));
		const notOwned = universeIds.find((id) => !allowed.has(id));
		if (notOwned)
			throw new McpGrantError('not_owner', `universe ${notOwned} is not yours to connect`);
		const off = universeIds.find((id) => !allowed.get(id));
		if (off)
			throw new McpGrantError('assistants_off', `universe ${off} has assistants switched off`);

		await tx
			.delete(mcpGrant)
			.where(and(eq(mcpGrant.userId, input.userId), eq(mcpGrant.clientId, input.clientId)));
		await tx.insert(mcpGrant).values(
			universeIds.map((universeId) => ({
				userId: input.userId,
				clientId: input.clientId,
				universeId,
				scopes
			}))
		);
	});
}

export interface LiveMcpGrant {
	universeId: string;
	slug: string;
	name: string;
	scopes: McpScope[];
	/** False while the world's switch is off: the grant stands, and every call on it is refused. */
	assistantsAllowed: boolean;
}

/**
 * What `clientId` is connected to on behalf of `userId` right now: the grant rows that still
 * point at a universe the user owns, with the scopes recorded on each and whether that
 * world lets assistants in. A row whose
 * universe is no longer theirs is not returned, and this read does not delete it. When none
 * of a client's rows is live, `resolveMcpPrincipal` calls `revokeMcpGrants`, which deletes all
 * the user's rows for that client along with the stored consent (what lets Better Auth skip
 * the consent page) and the refresh tokens, so the next authorization starts from the consent
 * page. While some row is live, a stale one stays until `replaceMcpGrants` replaces them.
 */
export async function liveMcpGrants(
	db: Db,
	input: { userId: string; clientId: string }
): Promise<LiveMcpGrant[]> {
	const rows = await db
		.select({
			universeId: mcpGrant.universeId,
			slug: universe.slug,
			name: universe.name,
			scopes: mcpGrant.scopes,
			assistantsAllowed: universe.assistantsAllowed
		})
		.from(mcpGrant)
		.innerJoin(universe, eq(universe.id, mcpGrant.universeId))
		.where(
			and(
				eq(mcpGrant.userId, input.userId),
				eq(mcpGrant.clientId, input.clientId),
				ownedBy(db, input.userId)
			)
		)
		.orderBy(universe.name);
	return rows.map((row) => ({ ...row, scopes: row.scopes.filter(isMcpScope) }));
}

export interface ConnectedAssistant {
	clientId: string;
	clientName: string | null;
	/** The owner who connected it: a world can have more than one. */
	userId: string;
	userName: string;
	universeId: string;
	scopes: McpScope[];
	connectedAt: Date;
	/** The last tool call it made that reached this world, or null when none of the records still
	 * kept (`MCP_CALL_RETENTION_DAYS`) has. */
	lastCallAt: Date | null;
}

/**
 * Every assistant connected to one universe, oldest first, for the world's settings: one row per
 * (owner, client), which is why the table has one row per universe rather than one per consent.
 * A grant whose user no longer owns the world reaches nothing and is not listed.
 */
export async function assistantsConnectedToUniverse(
	db: Db,
	universeId: string
): Promise<ConnectedAssistant[]> {
	const lastCall = db
		.select({
			userId: mcpCall.userId,
			clientId: mcpCall.clientId,
			at: max(mcpCall.createdAt).as('at')
		})
		.from(mcpCall)
		.where(eq(mcpCall.universeId, universeId))
		.groupBy(mcpCall.userId, mcpCall.clientId)
		.as('last_call');
	const rows = await db
		.select({
			clientId: mcpGrant.clientId,
			clientName: oauthClient.name,
			userId: mcpGrant.userId,
			userName: user.name,
			universeId: mcpGrant.universeId,
			scopes: mcpGrant.scopes,
			connectedAt: mcpGrant.createdAt,
			lastCallAt: lastCall.at
		})
		.from(mcpGrant)
		.innerJoin(universe, eq(universe.id, mcpGrant.universeId))
		.innerJoin(user, eq(user.id, mcpGrant.userId))
		.innerJoin(oauthClient, eq(oauthClient.clientId, mcpGrant.clientId))
		.leftJoin(
			lastCall,
			and(eq(lastCall.userId, mcpGrant.userId), eq(lastCall.clientId, mcpGrant.clientId))
		)
		.where(and(eq(mcpGrant.universeId, universeId), ownedBy(db, mcpGrant.userId)))
		.orderBy(mcpGrant.createdAt);
	return rows.map((row) => ({ ...row, scopes: row.scopes.filter(isMcpScope) }));
}

/**
 * Takes a universe (or every universe) away from a client. Grants are read on each `/mcp`
 * request, so the universe is cut off at once; no token has to expire first.
 *
 * Revoking one universe leaves the client connected to the others. When the last grant of a
 * (user, client) pair goes, the OAuth side goes with it: the user's stored consent (so the
 * next authorization shows the consent page instead of being waved through on the strength
 * of the old one) and every refresh token and opaque access token the pair holds (so the
 * client cannot quietly mint a new access token). Returns how many grant rows were deleted.
 */
export async function revokeMcpGrants(
	db: Db,
	input: { userId: string; clientId: string; universeId?: string }
): Promise<number> {
	return db.transaction(async (tx) => {
		const where = and(
			eq(mcpGrant.userId, input.userId),
			eq(mcpGrant.clientId, input.clientId),
			input.universeId ? eq(mcpGrant.universeId, input.universeId) : undefined
		);
		const deleted = await tx.delete(mcpGrant).where(where).returning({ id: mcpGrant.id });

		const remaining = await tx
			.select({ id: mcpGrant.id })
			.from(mcpGrant)
			.where(and(eq(mcpGrant.userId, input.userId), eq(mcpGrant.clientId, input.clientId)))
			.limit(1);
		if (remaining.length === 0) {
			await tx
				.delete(oauthConsent)
				.where(
					and(eq(oauthConsent.userId, input.userId), eq(oauthConsent.clientId, input.clientId))
				);
			await tx
				.delete(oauthAccessToken)
				.where(
					and(
						eq(oauthAccessToken.userId, input.userId),
						eq(oauthAccessToken.clientId, input.clientId)
					)
				);
			await tx
				.update(oauthRefreshToken)
				.set({ revoked: new Date() })
				.where(
					and(
						eq(oauthRefreshToken.userId, input.userId),
						eq(oauthRefreshToken.clientId, input.clientId)
					)
				);
		}
		return deleted.length;
	});
}

/**
 * Disconnects every app of one account: each grant, each stored consent and every token it
 * holds. For an account whose holder until now may not have been its address's owner
 * (LOR-1969), so it takes a transaction from the caller.
 */
export async function revokeAllMcpGrants(
	db: Pick<Db, 'delete' | 'update'>,
	userId: string
): Promise<void> {
	await db.delete(mcpGrant).where(eq(mcpGrant.userId, userId));
	await db.delete(oauthConsent).where(eq(oauthConsent.userId, userId));
	await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, userId));
	await db
		.update(oauthRefreshToken)
		.set({ revoked: new Date() })
		.where(eq(oauthRefreshToken.userId, userId));
}

/**
 * Deletes only the OAuth consent a (user, client) pair stored, so the next authorization shows
 * the consent page again. For a consent written a moment before its grants failed to be.
 */
export async function clearMcpConsent(
	db: Db,
	input: { userId: string; clientId: string }
): Promise<void> {
	await db
		.delete(oauthConsent)
		.where(and(eq(oauthConsent.userId, input.userId), eq(oauthConsent.clientId, input.clientId)));
}

/** The display name of a user, for the principal `resolveMcpPrincipal` hands back. */
export async function mcpUserSummary(
	db: Db,
	userId: string
): Promise<{ id: string; name: string; email: string } | null> {
	const [row] = await db
		.select({ id: user.id, name: user.name, email: user.email })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	return row ?? null;
}
