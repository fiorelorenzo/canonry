/**
 * LOR-1246: the three SvelteKit routes under `src/routes/.well-known/` forward to Better Auth
 * and add CORS, and this is that, called the way SvelteKit calls them, on the process's own
 * instance. What the documents say is asserted in `oauth-flow.test.ts` against an instance
 * with a known origin; what is asserted here is that the root-level paths actually reach it.
 */
import { env } from '#lib/server/runtime-env.ts';
import { describe, expect, it } from 'vitest';
import {
	GET as authorizationServer,
	OPTIONS
} from '../../../routes/.well-known/oauth-authorization-server/api/auth/+server.js';
import { GET as resourceMcp } from '../../../routes/.well-known/oauth-protected-resource/mcp/+server.js';
import { GET as resource } from '../../../routes/.well-known/oauth-protected-resource/+server.js';
import { mcpResource, resolveAuthOrigin } from './config.js';

const ORIGIN = resolveAuthOrigin(env);
/** The only part of a `RequestEvent` these routes read. Each route's own event type carries its
 * own route id, so one fake cannot be typed as all three. */
const event = (path: string, method = 'GET') =>
	({ request: new Request(`${ORIGIN}${path}`, { method }) }) as never;

describe('the well-known routes (LOR-1246)', () => {
	it.each([
		['/.well-known/oauth-protected-resource', resource],
		['/.well-known/oauth-protected-resource/mcp', resourceMcp]
	])('%s names the /mcp resource and its authorization server', async (path, handler) => {
		const response = await handler(event(path));
		expect(response.status).toBe(200);
		expect(response.headers.get('access-control-allow-origin')).toBe('*');
		expect(await response.json()).toMatchObject({
			resource: mcpResource(ORIGIN),
			authorization_servers: [`${ORIGIN}/api/auth`]
		});
	});

	it('/.well-known/oauth-authorization-server/api/auth is the issuer’s metadata, with CIMD and no registration', async () => {
		const response = await authorizationServer(
			event('/.well-known/oauth-authorization-server/api/auth')
		);
		expect(response.status).toBe(200);
		const metadata = (await response.json()) as Record<string, unknown>;
		expect(metadata).toMatchObject({
			issuer: `${ORIGIN}/api/auth`,
			authorization_endpoint: `${ORIGIN}/api/auth/oauth2/authorize`,
			token_endpoint: `${ORIGIN}/api/auth/oauth2/token`,
			client_id_metadata_document_supported: true,
			code_challenge_methods_supported: ['S256'],
			grant_types_supported: ['authorization_code', 'refresh_token']
		});
		expect(metadata.registration_endpoint).toBeUndefined();
	});

	it('answers a CORS preflight without touching Better Auth', async () => {
		const response = await OPTIONS(
			event('/.well-known/oauth-authorization-server/api/auth', 'OPTIONS')
		);
		expect(response.status).toBe(204);
		expect(response.headers.get('access-control-allow-origin')).toBe('*');
	});
});
