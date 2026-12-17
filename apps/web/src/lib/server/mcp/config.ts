/**
 * LOR-1246: what Better Auth is configured to do as the OAuth provider for MCP clients, in
 * one place, so `auth.ts` stays about sessions and the test that builds its own instance
 * and the production instance cannot disagree about a scope name or a lifetime.
 *
 * The three packages are Better Auth's own and this file reimplements none of them:
 *
 * - `jwt()` holds the signing keys and publishes `/api/auth/jwks`. Access tokens for `/mcp`
 *   are JWTs signed with them. Its own `/token` route and its `set-auth-jwt` header are
 *   switched off (`disabledPaths` in `auth.ts`, `disableSettingJwtHeader` below): both would
 *   hand a browser session a JWT signed with the key the access tokens use, which a
 *   resource server checking only issuer and audience could mistake for one.
 * - `mcp()` (`@better-auth/mcp`) is the OAuth 2.1 provider, built on
 *   `@better-auth/oauth-provider`: authorization code with PKCE (S256 only), the token
 *   endpoint, RFC 8707 resource binding, RFC 8414 authorization server metadata and RFC
 *   9728 protected resource metadata. Dynamic client registration is off, and stays off.
 * - `cimd()` (`@better-auth/cimd`) is Client ID Metadata Documents: a client's `client_id`
 *   is the HTTPS URL of a JSON document it hosts, and the provider fetches it, validates it
 *   against the MCP 2026-07-28 profile (which pins draft-00 and requires `client_name` and
 *   `redirect_uris`), caches it and stores the client. See `cimd-transport.ts` for the
 *   network boundary that fetch goes through.
 */
import { cimd } from '@better-auth/cimd';
import { mcp } from '@better-auth/mcp';
import { jwt } from 'better-auth/plugins';
import { MCP_SCOPES } from '@canonry/db';
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';

/** The path MCP clients are pointed at (`routes/mcp/+server.ts`, LOR-1315). */
export const MCP_PATH = '/mcp';

/**
 * LOR-1315: how much one connection (a user and the client they connected) may call. The window
 * slides: a call is counted for `windowSeconds` after it finished (`mcpCallWindow`). It is a limit
 * against a loop that does not stop, not a meter and not a plan: a GM working with an assistant
 * makes a few calls a minute, and the numbers leave a model that reads a whole world ten times
 * that.
 *
 * Proposals have their own, lower, limit because their cost is not Canonry's compute but the GM's
 * attention: every one is a card in the review queue (guardrail 1), and an assistant that files
 * them in a loop would bury the queue before anyone notices. Not configurable per deployment on
 * purpose; nothing here is a setting until somebody has a reason to want it different.
 */
export interface McpRateLimits {
	windowSeconds: number;
	/** Calls of any tool. */
	callsPerWindow: number;
	/** Calls of the propose tools, which count in the figure above as well. */
	proposalsPerWindow: number;
}

export const MCP_RATE_LIMITS: McpRateLimits = {
	windowSeconds: 60,
	callsPerWindow: 60,
	proposalsPerWindow: 20
};

/**
 * The scope that makes the provider issue a refresh token. It is a transport detail, not a
 * permission: the consent page does not list it as a choice, it follows the client's request
 * (a client that asks for it wants to stay connected without sending the GM back to the
 * browser every quarter of an hour).
 */
export const OFFLINE_ACCESS = 'offline_access';

/**
 * Access tokens live fifteen minutes. A JWT cannot be revoked once issued, so this is the
 * longest a token survives a change that `resolveMcpPrincipal` does not see on its own;
 * universe grants are read on every request and take effect at once, so what the short
 * lifetime bounds is mostly a stolen token's use of whatever the grants still allow.
 */
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

/**
 * Where the app is taken to be when no deployment URL is configured, so `mcp()` always has a
 * resource to bind to. A real deployment sets ORIGIN (or BETTER_AUTH_URL). A dev server on any
 * other host or port has to set it too to run the OAuth flow: tokens are bound to this URL,
 * and a client discovering the server at a different one would be handed a resource that is
 * not the address it is talking to. Everything else in the app is indifferent to it.
 */
export const FALLBACK_ORIGIN = 'http://localhost:5173';

/**
 * Better Auth's `baseURL` when no deployment URL is configured: a dynamic one, so each request
 * is answered for the host it arrived on, as Better Auth did before it had an OAuth provider.
 * Any port on `localhost`, a `*.localhost` name or a `127.x.x.x` address is accepted (every
 * worktree has its own loopback address, AGENTS.md), and nothing else, so the origin check that
 * guards the browser's own calls to `/api/auth` (the shell's sign-out) still refuses a stranger.
 *
 * A fixed `baseURL` is not an option here: the OAuth provider wants an issuer at startup, and
 * with one set, `svelteKitHandler` only recognises `/api/auth` on that exact origin, so a dev
 * server on any other host would answer every auth request with a 404.
 */
export const DEV_BASE_URL: { allowedHosts: string[]; fallback: string; protocol: 'http' } = {
	allowedHosts: ['localhost:*', '*.localhost:*', '127.0.0.*:*'],
	fallback: FALLBACK_ORIGIN,
	protocol: 'http'
};

/** The public origin of this deployment: `BETTER_AUTH_URL`, else `ORIGIN`, as `buildAuth`
 * has always read them, else the dev fallback. */
export function resolveAuthOrigin(vars: NodeJS.ProcessEnv): string {
	const configured = vars.BETTER_AUTH_URL ?? vars.ORIGIN;
	return new URL(configured || FALLBACK_ORIGIN).origin;
}

/** The protected resource identifier: the `aud` of every access token this server issues
 * and the `resource` a client sends. RFC 9728 and the MCP authorization spec want exactly
 * the URL of the MCP endpoint. */
export function mcpResource(origin: string): string {
	return `${origin}${MCP_PATH}`;
}

export interface OauthPluginOptions {
	/** The deployment's public origin, no path. */
	origin: string;
	/** The login page the authorize endpoint sends a signed-out user to. */
	loginPage: string;
	/** The consent page it sends a signed-in user to. */
	consentPage: string;
	/** The one network transport CIMD fetches metadata through. */
	fetchClientMetadataResource: ClientMetadataResourceFetch;
}

/**
 * The plugin list `betterAuth({ plugins })` gets. Order does not matter to Better Auth;
 * it is the order the documentation uses.
 */
export function buildOauthPlugins(options: OauthPluginOptions) {
	const resource = mcpResource(options.origin);
	return [
		jwt({ disableSettingJwtHeader: true }),
		mcp({
			loginPage: options.loginPage,
			consentPage: options.consentPage,
			resource,
			scopes: [...MCP_SCOPES, OFFLINE_ACCESS],
			// Strict rotation: a refresh token used twice revokes the family. `@better-auth/mcp`
			// defaults to a 30 second overlap window for clients that lose a refresh response,
			// and inside it a stolen refresh token is not treated as replay. A client that does
			// lose one sends the GM back through consent, which is cheaper than that exposure.
			refreshTokenReuseInterval: 0,
			// Only a person at a browser connects an assistant. The `client_credentials` grant has
			// no user and so no universes to reach; it is neither advertised nor accepted.
			grantTypes: ['authorization_code', 'refresh_token'],
			// Every client is a public CIMD client (`none`); there are no client secrets to
			// authenticate with, so none of the secret methods is advertised either.
			advertisedMetadata: { token_endpoint_auth_methods_supported: ['none'] },
			// The plugin mounts `/oauth2/create-client`, `update-client`, `delete-client`,
			// `client/rotate-secret`, `get-clients` and the resource equivalents for any signed-in
			// user unless these say no. Nobody registers a client by hand here: a client exists
			// only because its metadata document was fetched (CIMD), which does not pass through
			// these checks. Open sign-up would otherwise let anyone mint a client with a redirect
			// of their choosing. The `/admin/oauth2/*` routes are server-only and unaffected.
			clientPrivileges: () => false,
			resourcePrivileges: () => false,
			// One resource, `/mcp`, listed with its policy so the provider knows it: the scopes a
			// token for it may carry (anything else a client asks for is dropped, and a request
			// that asks for nothing else fails), and a short token lifetime. `mcp()` would have
			// added the bare identifier by itself.
			//
			// Better Auth writes this row to `oauth_resource` at startup and, by default, never
			// touches an existing one again, so a change to the policy below would not reach a
			// deployment that already has the row. Nothing edits it through the admin endpoints
			// (they need a session this app never grants one), so the code is the source of
			// truth and `merge` keeps the stored row equal to it.
			resourceSeedMode: 'merge',
			resources: [
				{
					identifier: resource,
					name: 'Canonry MCP',
					allowedScopes: [...MCP_SCOPES, OFFLINE_ACCESS],
					accessTokenTtl: ACCESS_TOKEN_TTL_SECONDS
				}
			]
		}),
		cimd({
			fetchClientMetadataResource: options.fetchClientMetadataResource,
			metadataProfile: 'mcp-2026-07-28'
		})
	];
}
