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
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';

/** The path MCP clients are pointed at. LOR-1315 mounts the endpoint itself. */
export const MCP_PATH = '/mcp';

/**
 * What an assistant can be allowed to do, named in the design ("One tool layer for the
 * Loremaster and for MCP", Auth). `canon:read` reads a universe, `canon:propose` files
 * proposals that a human still accepts, `session:submit` hands over a session transcript.
 * None of them can accept, reject, delete, publish or change settings: those are not
 * scopes, they are not tools.
 */
export const MCP_SCOPES = ['canon:read', 'canon:propose', 'session:submit'] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

export function isMcpScope(value: string): value is McpScope {
	return (MCP_SCOPES as readonly string[]).includes(value);
}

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
 * Where the dev server answers when no deployment URL is configured, so `mcp()` always has a
 * resource to bind to. A real deployment sets ORIGIN (or BETTER_AUTH_URL), and a dev server
 * on any other host or port has to set it too to run the OAuth flow: tokens are bound to
 * this URL, and a client discovering the server at a different one would be handed
 * metadata naming an address that is not the one it is talking to.
 */
export const FALLBACK_ORIGIN = 'http://localhost:5173';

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
			// One resource, `/mcp`, listed with its policy so the provider knows it: the scopes a
			// token for it may carry (anything else a client asks for is dropped, and a request
			// that asks for nothing else fails), and a short token lifetime. `mcp()` would have
			// added the bare identifier by itself.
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
