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
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { isMcpScope, type McpScope } from '../mcp-scopes.js';
import { user } from '../schema/auth.js';
import {
	mcpGrant,
	oauthAccessToken,
	oauthClient,
	oauthConsent,
	oauthRefreshToken
} from '../schema/oauth.js';
import { universe, universeMember } from '../schema/universe.js';

export class McpGrantError extends Error {
	constructor(
		readonly code: 'no_universe' | 'no_scope' | 'unknown_scope' | 'not_owner',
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
}

/** The universes `userId` owns: the recorded owner, or a `universe_member` row with the
 * owner role (the same two readings `universeAccessBySlug` gives "owner"). By name. */
export async function universesGrantableToAssistants(
	db: Db,
	userId: string
): Promise<GrantableUniverse[]> {
	return db
		.select({ id: universe.id, slug: universe.slug, name: universe.name })
		.from(universe)
		.where(ownedBy(db, userId))
		.orderBy(universe.name);
}

function ownedBy(db: Pick<Db, 'select'>, userId: string) {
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
 * Refuses an empty selection, a scope that is not in `MCP_SCOPES` and a universe the user
 * does not own, and writes nothing in any of those cases.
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
			.select({ id: universe.id })
			.from(universe)
			.where(and(inArray(universe.id, universeIds), ownedBy(tx, input.userId)));
		const ownedIds = new Set(owned.map((row) => row.id));
		const notOwned = universeIds.find((id) => !ownedIds.has(id));
		if (notOwned)
			throw new McpGrantError('not_owner', `universe ${notOwned} is not yours to connect`);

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
}

/**
 * What `clientId` can reach on behalf of `userId` right now: the grant rows that still
 * point at a universe the user owns, with the scopes recorded on each. A row whose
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
			scopes: mcpGrant.scopes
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
	universeId: string;
	scopes: McpScope[];
	connectedAt: Date;
}

/**
 * Every assistant connected to one universe, for the settings screen LOR-1250 builds: one
 * indexed read on `mcp_grant_universe_idx`. Not wired to a screen here; it is the reason the
 * table has one row per universe rather than one per consent.
 */
export async function assistantsConnectedToUniverse(
	db: Db,
	universeId: string
): Promise<ConnectedAssistant[]> {
	const rows = await db
		.select({
			clientId: mcpGrant.clientId,
			clientName: oauthClient.name,
			universeId: mcpGrant.universeId,
			scopes: mcpGrant.scopes,
			connectedAt: mcpGrant.createdAt
		})
		.from(mcpGrant)
		.innerJoin(oauthClient, eq(oauthClient.clientId, mcpGrant.clientId))
		.where(eq(mcpGrant.universeId, universeId))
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
