/**
 * LOR-1246: the one thing `/mcp` (LOR-1315) has to do before it looks at a tool call: turn a
 * bearer token into a verified user, the universes that user connected this client to, and
 * the scopes it may use in each. Everything cryptographic is Better Auth's
 * (`@better-auth/mcp`'s `requireMcpAuth`), and nothing here parses a JWT by hand:
 *
 * - the signature is checked against the provider's own signing keys, read in-process;
 * - the issuer must be this server's and the audience must be the `/mcp` resource, so a
 *   token minted for any other resource, or a browser session's JWT, is refused;
 * - expiry, not-before and the presence of `azp` (the client the token was issued to) are
 *   enforced, and a DPoP-bound token must come with a valid proof.
 *
 * A failure there answers 401 with the RFC 9728 `WWW-Authenticate: Bearer resource_metadata=`
 * challenge (so a client knows where to start the flow), and a token that is missing a
 * required scope answers 403 `insufficient_scope`. This file adds the part that is ours:
 * what the verified token may reach, decided by `mcp_grant`, not by the token.
 *
 * **Why the grants are read per request instead of being claims in the token.** A JWT cannot
 * be revoked, and the GM can take a universe away from an assistant in settings (LOR-1250).
 * A claim listing universes would keep working until the token expired; a row read on each
 * request stops working on the next one. The token carries identity and the scopes the user
 * accepted; the database carries the reach.
 */
import { requireMcpAuth } from '@better-auth/mcp';
import { createInsufficientScopeError } from 'better-auth/oauth2';
import { isMcpScope, liveMcpGrants, mcpUserSummary, type Db, type McpScope } from '@canonry/db';
import { env } from '#lib/server/runtime-env.ts';
import { auth as processAuth, type Auth } from '../auth.js';
import { db as processDb } from '../db.js';
import { mcpResource, resolveAuthOrigin } from './config.js';

export interface McpUniverseAccess {
	universeId: string;
	slug: string;
	name: string;
	/** What this assistant may do in this universe: the scopes granted for it, narrowed to the
	 * ones the token itself carries. Never empty. */
	scopes: McpScope[];
}

/** Who is calling, with what, and where. */
export interface McpPrincipal {
	user: { id: string; name: string; email: string };
	/** The OAuth client the token was issued to: its metadata document URL. */
	clientId: string;
	/** The scopes the token carries, whichever universes they apply to. */
	scopes: McpScope[];
	/** Every universe this client reaches for this user right now. Never empty. */
	universes: McpUniverseAccess[];
}

/** The claims of a verified access token this module reads. */
export interface McpTokenClaims {
	sub?: unknown;
	azp?: unknown;
	scope?: unknown;
}

/**
 * Joins a verified token's claims to what the user connected: null when the user is gone,
 * the token names no client, or nothing is granted any more (every grant revoked, the
 * universes no longer theirs, or none of the granted scopes is one the token carries).
 */
export async function resolveMcpPrincipal(
	db: Db,
	claims: McpTokenClaims
): Promise<McpPrincipal | null> {
	if (typeof claims.sub !== 'string' || typeof claims.azp !== 'string') return null;
	const tokenScopes = (typeof claims.scope === 'string' ? claims.scope.split(/\s+/) : []).filter(
		isMcpScope
	);
	if (tokenScopes.length === 0) return null;

	const person = await mcpUserSummary(db, claims.sub);
	if (!person) return null;

	const granted = await liveMcpGrants(db, { userId: claims.sub, clientId: claims.azp });
	const universes: McpUniverseAccess[] = [];
	for (const grant of granted) {
		const scopes = grant.scopes.filter((scope) => tokenScopes.includes(scope));
		if (scopes.length > 0) universes.push({ ...grant, scopes });
	}
	if (universes.length === 0) return null;

	return { user: person, clientId: claims.azp, scopes: tokenScopes, universes };
}

export class McpAccessError extends Error {
	constructor(
		readonly code: 'universe_not_granted' | 'scope_not_granted',
		message: string
	) {
		super(message);
		this.name = 'McpAccessError';
	}
}

/**
 * The access a principal has to one universe, named by id or slug, for one scope; throws
 * `McpAccessError` when it has none. `universe_not_granted` is the same answer whether the
 * universe does not exist, belongs to somebody else or was never connected, so a probing
 * assistant learns nothing about worlds it was not handed.
 */
export function requireUniverseScope(
	principal: McpPrincipal,
	universe: string,
	scope: McpScope
): McpUniverseAccess {
	const access = principal.universes.find(
		(candidate) => candidate.universeId === universe || candidate.slug === universe
	);
	if (!access) {
		throw new McpAccessError(
			'universe_not_granted',
			'That universe is not connected to this assistant.'
		);
	}
	if (!access.scopes.includes(scope)) {
		throw new McpAccessError(
			'scope_not_granted',
			`This assistant was not granted ${scope} in that universe.`
		);
	}
	return access;
}

export interface WithMcpAuthOptions {
	/** The Better Auth instance whose keys signed the token. Defaults to the process's. */
	auth?: Auth;
	/** Defaults to the process's database handle. */
	db?: Db;
	/** The protected resource tokens must be bound to. Defaults to `<ORIGIN>/mcp`. */
	resource?: string;
	/** Scopes every request must carry; a token without one gets 403 `insufficient_scope`. */
	requiredScopes?: readonly McpScope[];
}

/**
 * Wraps the `/mcp` request handler: `handler` only runs for a request whose bearer token
 * verified and still reaches at least one universe, and receives the principal. Everything
 * else is answered here:
 *
 * - no token, a malformed, expired, wrongly signed or wrongly addressed one: 401 with the
 *   protected-resource-metadata challenge;
 * - a token without a required scope: 403 `insufficient_scope` naming it;
 * - a token that verifies but reaches nothing (the user took every universe away, or
 *   deleted the account): 403 `insufficient_scope` asking for `canon:read`, which is the
 *   standard step-up a client answers by sending the user back through the consent page.
 */
export function withMcpAuth(
	handler: (request: Request, principal: McpPrincipal) => Response | Promise<Response>,
	options: WithMcpAuthOptions = {}
): (request: Request) => Promise<Response> {
	const resource = options.resource ?? mcpResource(resolveAuthOrigin(env));
	// `auth()` is resolved per request, not here: building the instance reads the database
	// and a route module is imported at build time.
	return (request) =>
		requireMcpAuth(
			options.auth ?? processAuth(),
			async (incoming, claims) => {
				const principal = await resolveMcpPrincipal(options.db ?? processDb(), claims);
				if (!principal) throw createInsufficientScopeError(['canon:read']);
				return handler(incoming, principal);
			},
			{ resource, requiredScopes: options.requiredScopes }
		)(request);
}
