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
import {
	isMcpScope,
	liveMcpGrants,
	mcpUserSummary,
	revokeMcpGrants,
	type Db,
	type McpScope
} from '@canonry/db';
import { createResourceServerChallenge } from '@better-auth/oauth-provider';
import { APIError } from 'better-auth/api';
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
	/** Every universe this client reaches for this user right now. Empty when every world it is
	 * connected to has assistants switched off. */
	universes: McpUniverseAccess[];
	/** The worlds it is connected to whose switch is off: no call on them runs. */
	switchedOff: McpUniverseAccess[];
}

/** What an assistant is told when a call names a world whose switch is off. */
export const SWITCHED_OFF_MESSAGE =
	'Connected assistants are switched off for that world. The game master can turn them on in ' +
	'Canonry, in the world’s Settings, under Connected assistants.';

/** The claims of a verified access token this module reads. */
export interface McpTokenClaims {
	sub?: unknown;
	azp?: unknown;
	scope?: unknown;
}

/**
 * Joins a verified token's claims to what the user connected: null when the user is gone,
 * the token names no client, or none of the granted scopes is one the token carries. When
 * nothing is granted at all any more (every grant revoked, the universes deleted or no longer
 * theirs) it clears the stored consent and refresh tokens and throws a 401 `invalid_token`
 * `APIError`, which `withMcpAuth` answers as such.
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
	const switchedOff: McpUniverseAccess[] = [];
	for (const { assistantsAllowed, ...grant } of granted) {
		const scopes = grant.scopes.filter((scope) => tokenScopes.includes(scope));
		if (scopes.length === 0) continue;
		(assistantsAllowed ? universes : switchedOff).push({ ...grant, scopes });
	}
	if (universes.length === 0 && switchedOff.length === 0) {
		// Nothing is granted any more: the universe was deleted, changed hands, or the grants
		// were never written. Better Auth would still wave this user and client through its
		// authorize endpoint on the stored consent, handing back a code that resolves to nothing
		// again. So the stored consent and refresh tokens go (what `revokeMcpGrants` does when
		// the last grant goes), and the client is told its token is no good, which sends it
		// back through authorization and onto the consent page. A token that merely lacks the
		// scope for what the grants allow is a step-up, not this: it keeps its connection.
		if (granted.length === 0) {
			await revokeMcpGrants(db, { userId: claims.sub, clientId: claims.azp });
			throw new APIError('UNAUTHORIZED', {
				error: 'invalid_token',
				error_description: 'This assistant is no longer connected to any universe.'
			});
		}
		return null;
	}

	return { user: person, clientId: claims.azp, scopes: tokenScopes, universes, switchedOff };
}

export class McpAccessError extends Error {
	constructor(
		readonly code: 'universe_not_granted' | 'scope_not_granted' | 'universe_switched_off',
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
 * assistant learns nothing about worlds it was not handed. `universe_switched_off` is only
 * said about a world it was handed.
 */
export function requireUniverseScope(
	principal: McpPrincipal,
	universe: string,
	scope: McpScope
): McpUniverseAccess {
	const access = [...principal.universes, ...principal.switchedOff].find(
		(candidate) => candidate.universeId === universe || candidate.slug === universe
	);
	if (!access) {
		throw new McpAccessError(
			'universe_not_granted',
			'That universe is not connected to this assistant.'
		);
	}
	if (principal.switchedOff.includes(access)) {
		throw new McpAccessError('universe_switched_off', SWITCHED_OFF_MESSAGE);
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
 * - a token that verifies but whose user has no live grant for the client (the user took every
 *   universe away, the universe is gone, or the account was deleted): 401 `invalid_token`, and
 *   the stored consent is cleared, so the client re-authorizes into the consent page;
 * - a token that verifies but carries none of the scopes granted: 403 `insufficient_scope`
 *   asking for `canon:read`, the standard step-up.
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
				let principal: McpPrincipal | null;
				try {
					principal = await resolveMcpPrincipal(options.db ?? processDb(), claims);
				} catch (err) {
					// The same 401 `invalid_token` challenge and JSON-RPC body `requireMcpAuth` gives a
					// token that failed verification.
					const challenge =
						err instanceof APIError
							? createResourceServerChallenge(err, resource, { request: incoming })
							: undefined;
					if (!challenge) throw err;
					const headers = new Headers(challenge.headers);
					headers.set('Content-Type', 'application/json');
					return new Response(
						JSON.stringify({
							jsonrpc: '2.0',
							error: { code: -32000, message: challenge.message },
							id: null
						}),
						{ status: challenge.statusCode, headers }
					);
				}
				if (!principal) throw createInsufficientScopeError(['canon:read']);
				return handler(incoming, principal);
			},
			{ resource, requiredScopes: options.requiredScopes }
		)(request);
}
