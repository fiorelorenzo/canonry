/**
 * LOR-1246: the well-known documents an MCP client reads before it has a token. Better Auth
 * writes them (`mcp()` serves the RFC 9728 protected resource metadata, the OAuth provider
 * serves the RFC 8414 authorization server metadata) and answers them from its own handler
 * whatever the path; what it cannot do is receive the request, because SvelteKit's mount
 * (`svelteKitHandler` in `hooks.server.ts`) forwards only `/api/auth/*`, and these paths are
 * at the root of the origin, where the specs put them. The three routes under
 * `src/routes/.well-known/` are that forwarding and nothing else:
 *
 * - `/.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp`
 *   (RFC 9728 §3.1: the resource's path appended; the second is the one a client derives
 *   from `https://<origin>/mcp`, the first the fallback) name the resource, its authorization
 *   server and the scopes it understands;
 * - `/.well-known/oauth-authorization-server/api/auth` (RFC 8414 §3.1: the issuer is
 *   `https://<origin>/api/auth`, so its path is inserted after the well-known segment) names
 *   the authorize, token and JWKS endpoints and says that Client ID Metadata Documents are
 *   supported (`client_id_metadata_document_supported`) and registration is not offered.
 *
 * The documents are public by definition, so they answer any origin (a browser based MCP
 * client reads them cross-origin) and never with credentials.
 */
import { auth } from '../auth.js';

const CORS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, HEAD, OPTIONS',
	'access-control-allow-headers': 'mcp-protocol-version, content-type'
};

export async function serveDiscovery(request: Request): Promise<Response> {
	if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
	const response = await auth().handler(request);
	const headers = new Headers(response.headers);
	for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
	return new Response(response.body, { status: response.status, headers });
}
