/**
 * LOR-1246: the authorization code flow an MCP client runs against Canonry, end to end and in
 * process, with nothing of Better Auth mocked: a real instance on the test database, the
 * real `mcp()`/`cimd()`/`jwt()` plugins, a real sign-up, a real authorization request with
 * PKCE, the real consent step (`submitConsent`, which the consent page's form action calls),
 * a real token exchange, and the real `withMcpAuth` guard `/mcp` will sit behind.
 *
 * The one seam is the network: a client under test has no public HTTPS address, so the CIMD
 * transport is a function that answers for the `.test` metadata URL in memory. Everything
 * the transport is supposed to refuse is tested against the real one in `cimd-transport.test.ts`.
 *
 * What it proves, in the order the card asks for it: a client that identifies itself only by
 * a metadata URL completes the flow and receives a JWT bound to `<origin>/mcp`; the guard
 * accepts it; and refuses a token for another audience, an expired one, and a universe the
 * GM did not hand over.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, MCP_SCOPES, revokeMcpGrants, type Db } from '@canonry/db';
import { mcpGrant, oauthClient, oauthConsent, universe } from '@canonry/db/schema';
import { createAuth, type Auth } from '#lib/server/auth.ts';
import { env } from '#lib/server/runtime-env.ts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConsentRequestError, readSignedQuery, signedQueryOf, submitConsent } from './consent.js';
import { mcpResource } from './config.js';
import {
	McpAccessError,
	requireUniverseScope,
	withMcpAuth,
	type McpPrincipal,
	type WithMcpAuthOptions
} from './verify.js';

const ORIGIN = 'https://canonry.test';
const ISSUER = `${ORIGIN}/api/auth`;
const RESOURCE = mcpResource(ORIGIN);
const CLIENT_ID = 'https://assistant.test/client.json';
const LOOPBACK_REDIRECT = 'http://127.0.0.1:8123/callback';
const HTTPS_REDIRECT = 'https://assistant.test/oauth/callback';

const CLIENT_DOCUMENT = {
	client_id: CLIENT_ID,
	client_name: 'Test Assistant',
	client_uri: 'https://assistant.test',
	redirect_uris: [LOOPBACK_REDIRECT, HTTPS_REDIRECT],
	grant_types: ['authorization_code', 'refresh_token'],
	response_types: ['code'],
	token_endpoint_auth_method: 'none'
};

/** Answers the CIMD fetch for the one `.test` client in memory; a counter lets a test see
 * how often the provider went to the network. */
interface MetadataTransport {
	fetchClientMetadataResource: (input: RequestInfo | URL) => Promise<Response>;
	/** Every URL the provider fetched, in order. */
	fetched: string[];
}

function metadataTransport(documents: Record<string, unknown>): MetadataTransport {
	const fetched: string[] = [];
	const fetchClientMetadataResource = async (input: RequestInfo | URL) => {
		const url = String(input instanceof Request ? input.url : input);
		fetched.push(url);
		const document = documents[url];
		if (!document) return new Response('not found', { status: 404 });
		return new Response(JSON.stringify(document), {
			status: 200,
			headers: { 'content-type': 'application/json', 'cache-control': 'max-age=60' }
		});
	};
	return { fetchClientMetadataResource, fetched };
}

/** Where a redirect points. Better Auth sends the consent page as a path on this origin and
 * the client's own redirect as an absolute URL. */
function locationOf(response: Response): URL {
	return new URL(response.headers.get('location') ?? '', ORIGIN);
}

function pkce() {
	const verifier = randomBytes(32).toString('base64url');
	const challenge = createHash('sha256').update(verifier).digest('base64url');
	return { verifier, challenge };
}

/** A signed-up GM who owns two universes, and the cookie of their session. */
interface TestGm {
	userId: string;
	cookie: string;
	first: typeof universe.$inferSelect;
	second: typeof universe.$inferSelect;
}

describe('the MCP authorization code flow with PKCE and a Client ID Metadata Document (LOR-1246)', () => {
	let db: Db;
	let auth: Auth;
	let transport: MetadataTransport;

	beforeAll(() => {
		db = createDb(env.DATABASE_URL ?? '', { max: 4 });
		transport = metadataTransport({ [CLIENT_ID]: CLIENT_DOCUMENT });
		auth = createAuth({
			baseURL: ORIGIN,
			origin: ORIGIN,
			fetchClientMetadataResource: transport.fetchClientMetadataResource
		});
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function gm(): Promise<TestGm> {
		const email = `gm-${randomUUID()}@canonry.invalid`;
		const { headers, response } = await auth.api.signUpEmail({
			body: { name: 'A Game Master', email, password: 'a-long-enough-password' },
			returnHeaders: true
		});
		const cookie = headers
			.getSetCookie()
			.map((line) => line.split(';')[0])
			.join('; ');
		const userId = response.user.id;
		const [first] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Valdoria',
				slug: `valdoria-${randomUUID()}`,
				kind: 'homebrew',
				assistantsAllowed: true
			})
			.returning();
		const [second] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Ashmark',
				slug: `ashmark-${randomUUID()}`,
				kind: 'homebrew',
				assistantsAllowed: true
			})
			.returning();
		return { userId, cookie, first: first!, second: second! };
	}

	/**
	 * Steps one to three of the flow: the client sends the browser to the authorize endpoint,
	 * which (the GM being signed in, and `prompt=consent` as the MCP SDK sends it) redirects
	 * to the consent page with a signed copy of the request.
	 */
	async function authorize(cookie: string, overrides: Record<string, string> = {}) {
		const { verifier, challenge } = pkce();
		const query = new URLSearchParams({
			response_type: 'code',
			client_id: CLIENT_ID,
			redirect_uri: LOOPBACK_REDIRECT,
			scope: 'canon:read canon:propose offline_access',
			state: 'state-1',
			code_challenge: challenge,
			code_challenge_method: 'S256',
			resource: RESOURCE,
			prompt: 'consent',
			...overrides
		});
		// An empty override means "send none", as a client re-authorizing does.
		for (const [key, value] of [...query]) if (value === '') query.delete(key);
		const response = await auth.handler(
			new Request(`${ISSUER}/oauth2/authorize?${query}`, {
				headers: { cookie, accept: 'text/html' }
			})
		);
		return { response, verifier, query };
	}

	async function exchange(code: string, verifier: string, extra: Record<string, string> = {}) {
		const response = await auth.handler(
			new Request(`${ISSUER}/oauth2/token`, {
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({
					grant_type: 'authorization_code',
					code,
					redirect_uri: LOOPBACK_REDIRECT,
					client_id: CLIENT_ID,
					code_verifier: verifier,
					resource: RESOURCE,
					...extra
				})
			})
		);
		return { status: response.status, body: (await response.json()) as Record<string, unknown> };
	}

	/** The whole flow for a user who ticks `universeIds` and `scopes` on the consent page. */
	async function connect(
		who: TestGm,
		choice: { universeIds: string[]; scopes: string[] },
		overrides: Record<string, string> = {}
	) {
		const { response, verifier } = await authorize(who.cookie, overrides);
		expect(response.status).toBe(302);
		const consent = locationOf(response);
		expect(consent.origin + consent.pathname).toBe(`${ORIGIN}/auth/consent`);
		const signedQuery = signedQueryOf(consent.search);
		expect(signedQuery).not.toBeNull();

		const next = new URL(
			await submitConsent({
				auth,
				db,
				headers: new Headers({ cookie: who.cookie }),
				userId: who.userId,
				signedQuery: signedQuery!,
				resource: RESOURCE,
				choice: { decision: 'allow', ...choice }
			})
		);
		const code = next.searchParams.get('code');
		expect(code, `no code in ${next}`).toBeTruthy();
		expect(next.searchParams.get('state')).toBe('state-1');
		// RFC 9207: the authorization response names its issuer.
		expect(next.searchParams.get('iss')).toBe(ISSUER);
		const token = await exchange(code!, verifier);
		expect(token.status, JSON.stringify(token.body)).toBe(200);
		return token.body as {
			access_token: string;
			refresh_token?: string;
			scope: string;
			expires_in: number;
			token_type: string;
		};
	}

	function decode(jwt: string) {
		const [header, payload] = jwt.split('.');
		return {
			header: JSON.parse(Buffer.from(header!, 'base64url').toString()) as Record<string, unknown>,
			payload: JSON.parse(Buffer.from(payload!, 'base64url').toString()) as Record<string, unknown>
		};
	}

	/** `/mcp` as LOR-1315 will build it: the guard, then a handler that gets the principal. */
	function mcpEndpoint(options: WithMcpAuthOptions = {}) {
		return withMcpAuth((_request, principal) => Response.json(principal satisfies McpPrincipal), {
			auth,
			db,
			resource: RESOURCE,
			...options
		});
	}

	async function call(token: string | null, endpoint = mcpEndpoint()) {
		const response = await endpoint(
			new Request(RESOURCE, {
				method: 'POST',
				headers: {
					...(token ? { authorization: `Bearer ${token}` } : {}),
					'content-type': 'application/json'
				},
				body: '{}'
			})
		);
		return response;
	}

	it('issues a JWT bound to /mcp, to a client known only by its metadata URL', async () => {
		const who = await gm();
		const token = await connect(who, {
			universeIds: [who.first.id],
			scopes: ['canon:read', 'canon:propose']
		});

		expect(token.token_type).toBe('Bearer');
		expect(
			token.refresh_token,
			'offline_access was asked for, so the client stays connected'
		).toBeTruthy();
		expect(token.scope.split(' ').sort()).toEqual([
			'canon:propose',
			'canon:read',
			'offline_access'
		]);

		const { header, payload } = decode(token.access_token);
		expect(header.alg).toBe('EdDSA');
		expect(header.kid).toBeTruthy();
		expect(payload.iss).toBe(ISSUER);
		expect(payload.aud).toBe(RESOURCE);
		expect(payload.sub).toBe(who.userId);
		expect(payload.azp).toBe(CLIENT_ID);
		expect(typeof payload.exp).toBe('number');
		// Fifteen minutes, the policy on the resource.
		expect((payload.exp as number) - (payload.iat as number)).toBe(15 * 60);

		// Stored as a client of provenance `cimd`, from the document and nothing else.
		const [stored] = await db.select().from(oauthClient).where(eq(oauthClient.clientId, CLIENT_ID));
		expect(stored?.clientDiscoveryId).toBe('cimd');
		expect(stored?.name).toBe('Test Assistant');
		expect(stored?.redirectUris).toEqual(CLIENT_DOCUMENT.redirect_uris);
	});

	it('lets the guard through with the user, the universe that was handed over and its scopes', async () => {
		const who = await gm();
		const token = await connect(who, {
			universeIds: [who.first.id],
			scopes: ['canon:read', 'canon:propose']
		});

		const response = await call(token.access_token);
		expect(response.status).toBe(200);
		const principal = (await response.json()) as McpPrincipal;
		expect(principal.user.id).toBe(who.userId);
		expect(principal.clientId).toBe(CLIENT_ID);
		expect(principal.scopes.sort()).toEqual(['canon:propose', 'canon:read']);
		expect(principal.universes.map((u) => [u.universeId, u.scopes.sort()])).toEqual([
			[who.first.id, ['canon:propose', 'canon:read']]
		]);
	});

	it('refuses a request with no token, with the challenge that starts the flow', async () => {
		const response = await call(null);
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toContain('resource_metadata=');
	});

	it('refuses a token issued for another audience', async () => {
		const who = await gm();
		const token = await connect(who, { universeIds: [who.first.id], scopes: ['canon:read'] });
		const { payload } = decode(token.access_token);

		// Signed with the real key, for the right user and client, but for a different resource.
		const { token: elsewhere } = await auth.api.signJWT({
			body: { payload: { ...payload, aud: 'https://canonry.test/other' } }
		});

		const response = await call(elsewhere);
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toContain('invalid_token');
		// The same payload with the right audience is accepted, so it was the audience.
		const { token: right } = await auth.api.signJWT({
			body: { payload: { ...payload, aud: RESOURCE } }
		});
		expect((await call(right)).status).toBe(200);
	});

	it('refuses an expired token', async () => {
		const who = await gm();
		const token = await connect(who, { universeIds: [who.first.id], scopes: ['canon:read'] });
		const { payload } = decode(token.access_token);
		const past = Math.floor(Date.now() / 1000) - 3600;

		const { token: expired } = await auth.api.signJWT({
			body: { payload: { ...payload, iat: past - 900, exp: past } }
		});

		const response = await call(expired);
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toContain('invalid_token');
	});

	it('refuses a token signed by someone else', async () => {
		const who = await gm();
		const token = await connect(who, { universeIds: [who.first.id], scopes: ['canon:read'] });
		const [header, payload] = token.access_token.split('.');
		const forged = `${header}.${payload}.${Buffer.alloc(64).toString('base64url')}`;
		expect((await call(forged)).status).toBe(401);
	});

	it('reaches only the universes the GM picked, never the other one they own', async () => {
		const who = await gm();
		const token = await connect(who, { universeIds: [who.first.id], scopes: ['canon:read'] });
		const principal = (await (await call(token.access_token)).json()) as McpPrincipal;

		expect(requireUniverseScope(principal, who.first.id, 'canon:read').universeId).toBe(
			who.first.id
		);
		expect(requireUniverseScope(principal, who.first.slug, 'canon:read').universeId).toBe(
			who.first.id
		);
		// Owned by the same person, not handed over.
		expect(() => requireUniverseScope(principal, who.second.id, 'canon:read')).toThrow(
			McpAccessError
		);
		// A scope that was not granted in a universe that was.
		expect(() => requireUniverseScope(principal, who.first.id, 'canon:propose')).toThrow(
			/not granted canon:propose/
		);
		// Somebody else's world, and one that does not exist, look the same.
		const stranger = await gm();
		for (const other of [stranger.first.id, randomUUID()]) {
			expect(() => requireUniverseScope(principal, other, 'canon:read')).toThrowError(
				expect.objectContaining({ code: 'universe_not_granted' })
			);
		}
	});

	it('carries only the scopes the GM left ticked, and asks for the rest as step-up', async () => {
		const who = await gm();
		const token = await connect(who, { universeIds: [who.first.id], scopes: ['canon:read'] });
		expect(token.scope.split(' ').sort()).toEqual(['canon:read', 'offline_access']);

		const needsPropose = mcpEndpoint({ requiredScopes: ['canon:propose'] });
		const response = await call(token.access_token, needsPropose);
		expect(response.status).toBe(403);
		expect(response.headers.get('www-authenticate')).toContain('insufficient_scope');
		expect(response.headers.get('www-authenticate')).toContain('canon:propose');
	});

	it('cuts a universe off the moment it is revoked, while the token is still valid', async () => {
		const who = await gm();
		const token = await connect(who, {
			universeIds: [who.first.id, who.second.id],
			scopes: ['canon:read']
		});
		const before = (await (await call(token.access_token)).json()) as McpPrincipal;
		expect(before.universes).toHaveLength(2);

		await revokeMcpGrants(db, {
			userId: who.userId,
			clientId: CLIENT_ID,
			universeId: who.second.id
		});
		const afterOne = (await (await call(token.access_token)).json()) as McpPrincipal;
		expect(afterOne.universes.map((u) => u.universeId)).toEqual([who.first.id]);

		await revokeMcpGrants(db, { userId: who.userId, clientId: CLIENT_ID });
		const response = await call(token.access_token);
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toContain('invalid_token');
	});

	it('keeps the connection when a token merely lacks the scope the grants allow (step-up, not a dead end)', async () => {
		const who = await gm();
		const token = await connect(who, {
			universeIds: [who.first.id],
			scopes: ['canon:read']
		});
		await db
			.update(mcpGrant)
			.set({ scopes: ['canon:propose'] })
			.where(eq(mcpGrant.userId, who.userId));
		const response = await call(token.access_token);
		expect(response.status).toBe(403);
		expect(response.headers.get('www-authenticate')).toContain('insufficient_scope');
		expect(await consentRows(who.userId)).toBe(1);
	});

	async function consentRows(userId: string) {
		const rows = await db.select().from(oauthConsent).where(eq(oauthConsent.userId, userId));
		return rows.length;
	}

	describe('a connection whose grants are gone (stale consent)', () => {
		/** A browser comes back to the authorize endpoint with no `prompt`, as a client
		 * re-authorizing after a 401 does. */
		async function reauthorize(who: TestGm) {
			const { response } = await authorize(who.cookie, {
				prompt: '',
				scope: 'canon:read offline_access'
			});
			expect(response.status).toBe(302);
			return locationOf(response);
		}

		it('sends the GM to the consent page, not a silent code, after the universe is deleted', async () => {
			const who = await gm();
			const token = await connect(who, { universeIds: [who.first.id], scopes: ['canon:read'] });
			// Better Auth skips the page while its stored consent covers the request.
			expect((await reauthorize(who)).searchParams.get('code')).not.toBeNull();

			await db.delete(universe).where(eq(universe.id, who.first.id));

			// The token verifies but reaches nothing: 401, and the client is sent back through
			// authorization, which now lands on the consent page.
			const response = await call(token.access_token);
			expect(response.status).toBe(401);
			expect(response.headers.get('www-authenticate')).toContain('invalid_token');
			const next = await reauthorize(who);
			expect(next.origin + next.pathname).toBe(`${ORIGIN}/auth/consent`);

			// And a fresh choice works from there.
			const again = await connect(who, { universeIds: [who.second.id], scopes: ['canon:read'] });
			const principal = (await (await call(again.access_token)).json()) as McpPrincipal;
			expect(principal.universes.map((u) => u.universeId)).toEqual([who.second.id]);
		});

		it('refuses the old refresh token once the grants are gone', async () => {
			const who = await gm();
			const token = await connect(who, { universeIds: [who.first.id], scopes: ['canon:read'] });
			await db.delete(universe).where(eq(universe.id, who.first.id));
			expect((await call(token.access_token)).status).toBe(401);
			const refreshed = await auth.handler(
				new Request(`${ISSUER}/oauth2/token`, {
					method: 'POST',
					headers: { 'content-type': 'application/x-www-form-urlencoded' },
					body: new URLSearchParams({
						grant_type: 'refresh_token',
						refresh_token: token.refresh_token!,
						client_id: CLIENT_ID,
						resource: RESOURCE
					})
				})
			);
			expect(refreshed.status).toBeGreaterThanOrEqual(400);
		});

		it('stores no consent when the choice names a universe that is not the GM’s', async () => {
			const who = await gm();
			const stranger = await gm();
			const { response } = await authorize(who.cookie);
			await expect(
				submitConsent({
					auth,
					db,
					headers: new Headers({ cookie: who.cookie }),
					userId: who.userId,
					signedQuery: signedQueryOf(locationOf(response).search)!,
					resource: RESOURCE,
					choice: { decision: 'allow', universeIds: [stranger.first.id], scopes: ['canon:read'] }
				})
			).rejects.toThrow(/not yours/);
			expect(await consentRows(who.userId)).toBe(0);
		});

		it('shows the consent page again with prompt=consent, to add a universe to a connection', async () => {
			const who = await gm();
			await connect(who, { universeIds: [who.first.id], scopes: ['canon:read'] });
			const { response } = await authorize(who.cookie, { prompt: 'consent' });
			const next = locationOf(response);
			expect(next.origin + next.pathname).toBe(`${ORIGIN}/auth/consent`);
		});
	});

	it('refreshes the token, and rotates the refresh token', async () => {
		const who = await gm();
		const token = await connect(who, { universeIds: [who.first.id], scopes: ['canon:read'] });
		const refresh = async (refreshToken: string) => {
			const response = await auth.handler(
				new Request(`${ISSUER}/oauth2/token`, {
					method: 'POST',
					headers: { 'content-type': 'application/x-www-form-urlencoded' },
					body: new URLSearchParams({
						grant_type: 'refresh_token',
						refresh_token: refreshToken,
						client_id: CLIENT_ID,
						resource: RESOURCE
					})
				})
			);
			return { status: response.status, body: (await response.json()) as Record<string, string> };
		};

		const first = await refresh(token.refresh_token!);
		expect(first.status, JSON.stringify(first.body)).toBe(200);
		expect(decode(first.body.access_token!).payload.aud).toBe(RESOURCE);
		expect(first.body.refresh_token).not.toBe(token.refresh_token);
		expect((await call(first.body.access_token!)).status).toBe(200);

		// The old refresh token is spent; presenting it again is a replay and is refused.
		expect((await refresh(token.refresh_token!)).status).toBe(400);
	});

	it('will not issue a token for a resource other than /mcp', async () => {
		const who = await gm();
		const { response } = await authorize(who.cookie, { resource: 'https://canonry.test/other' });
		// Either an error redirect to the client or an error page: never the consent page.
		const location = response.headers.get('location') ?? '';
		expect(location).toContain('error=invalid_target');
		expect(location.startsWith(LOOPBACK_REDIRECT)).toBe(true);
	});

	it('will not put a code in anyone’s hands without the PKCE verifier', async () => {
		const who = await gm();
		const { response } = await authorize(who.cookie, { code_challenge_method: 'plain' });
		expect(response.headers.get('location') ?? '').toContain('error=invalid_request');

		const wrong = await authorize(who.cookie);
		const consent = locationOf(wrong.response);
		const next = new URL(
			await submitConsent({
				auth,
				db,
				headers: new Headers({ cookie: who.cookie }),
				userId: who.userId,
				signedQuery: signedQueryOf(consent.search)!,
				resource: RESOURCE,
				choice: { decision: 'allow', universeIds: [who.first.id], scopes: ['canon:read'] }
			})
		);
		const attempt = await exchange(next.searchParams.get('code')!, pkce().verifier);
		expect(attempt.status).toBe(400);
		expect(attempt.body.error).toBe('invalid_grant');
	});

	describe('the consent step', () => {
		it('writes no grant and no consent when the GM refuses, and the client gets access_denied', async () => {
			const who = await gm();
			const { response } = await authorize(who.cookie);
			const consent = locationOf(response);
			const next = new URL(
				await submitConsent({
					auth,
					db,
					headers: new Headers({ cookie: who.cookie }),
					userId: who.userId,
					signedQuery: signedQueryOf(consent.search)!,
					resource: RESOURCE,
					choice: { decision: 'deny', universeIds: [], scopes: [] }
				})
			);
			expect(next.searchParams.get('error')).toBe('access_denied');
			expect(next.searchParams.get('code')).toBeNull();
		});

		it('refuses an allow with no universe, no scope, an unasked scope or someone else’s universe', async () => {
			const who = await gm();
			const stranger = await gm();
			const { response } = await authorize(who.cookie);
			const signedQuery = signedQueryOf(locationOf(response).search)!;
			const attempt = (choice: { universeIds: string[]; scopes: string[] }) =>
				submitConsent({
					auth,
					db,
					headers: new Headers({ cookie: who.cookie }),
					userId: who.userId,
					signedQuery,
					resource: RESOURCE,
					choice: { decision: 'allow', ...choice }
				});

			await expect(attempt({ universeIds: [], scopes: ['canon:read'] })).rejects.toMatchObject({
				code: 'no_universe'
			});
			await expect(attempt({ universeIds: [who.first.id], scopes: [] })).rejects.toMatchObject({
				code: 'no_scope_chosen'
			});
			// `session:submit` is a real scope, but this client did not ask for it.
			await expect(
				attempt({ universeIds: [who.first.id], scopes: ['session:submit'] })
			).rejects.toBeInstanceOf(ConsentRequestError);
			await expect(
				attempt({ universeIds: [stranger.first.id], scopes: ['canon:read'] })
			).rejects.toThrow(/not yours/);
		});

		it('rejects a query whose signature does not match, however the parameters were changed', async () => {
			const who = await gm();
			const { response } = await authorize(who.cookie);
			const signedQuery = signedQueryOf(locationOf(response).search)!;
			expect(await readSignedQuery(auth, signedQuery)).not.toBeNull();

			const tampered = new URLSearchParams(signedQuery);
			tampered.set('redirect_uri', 'https://attacker.test/callback');
			expect(await readSignedQuery(auth, tampered.toString())).toBeNull();
			await expect(
				submitConsent({
					auth,
					db,
					headers: new Headers({ cookie: who.cookie }),
					userId: who.userId,
					signedQuery: tampered.toString(),
					resource: RESOURCE,
					choice: { decision: 'allow', universeIds: [who.first.id], scopes: ['canon:read'] }
				})
			).rejects.toMatchObject({ code: 'invalid_query' });
		});

		it('replaces what the client reached before when the GM connects it again', async () => {
			const who = await gm();
			await connect(who, { universeIds: [who.first.id, who.second.id], scopes: ['canon:read'] });
			const again = await connect(who, { universeIds: [who.second.id], scopes: ['canon:read'] });
			const principal = (await (await call(again.access_token)).json()) as McpPrincipal;
			expect(principal.universes.map((u) => u.universeId)).toEqual([who.second.id]);
		});
	});

	describe('client identity', () => {
		it('refuses a client whose metadata document cannot be fetched', async () => {
			const who = await gm();
			const { response } = await authorize(who.cookie, {
				client_id: 'https://nobody.test/client.json'
			});
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({
				error: 'invalid_client',
				error_description: expect.stringContaining('HTTP 404')
			});
		});

		it('refuses a document whose client_id is not the URL it was served from', async () => {
			const impostor = 'https://impostor.test/client.json';
			const local = metadataTransport({
				[impostor]: { ...CLIENT_DOCUMENT, client_id: 'https://assistant.test/client.json' }
			});
			const isolated = createAuth({
				baseURL: ORIGIN,
				origin: ORIGIN,
				fetchClientMetadataResource: local.fetchClientMetadataResource
			});
			const who = await gm();
			const response = await isolated.handler(
				new Request(
					`${ISSUER}/oauth2/authorize?${new URLSearchParams({
						response_type: 'code',
						client_id: impostor,
						redirect_uri: LOOPBACK_REDIRECT,
						scope: 'canon:read',
						code_challenge: pkce().challenge,
						code_challenge_method: 'S256',
						resource: RESOURCE
					})}`,
					{ headers: { cookie: who.cookie } }
				)
			);
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({
				error: 'invalid_client',
				error_description: expect.stringContaining('does not match the metadata document URL')
			});
		});

		it('refuses a redirect_uri the document does not list', async () => {
			const who = await gm();
			const { response } = await authorize(who.cookie, {
				redirect_uri: 'https://attacker.test/callback'
			});
			// Never to the address the attacker named: an error page of our own.
			const location = response.headers.get('location') ?? '';
			expect(location).toContain(`${ORIGIN}/api/auth/error`);
			expect(location).toContain('error=invalid_redirect');
		});

		it('does not offer dynamic client registration', async () => {
			const response = await auth.handler(
				new Request(`${ISSUER}/oauth2/register`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ redirect_uris: ['https://attacker.test/cb'] })
				})
			);
			expect(response.status).toBeGreaterThanOrEqual(400);
			const metadata = (await (
				await auth.handler(new Request(`${ORIGIN}/.well-known/oauth-authorization-server/api/auth`))
			).json()) as Record<string, unknown>;
			expect(metadata.registration_endpoint).toBeUndefined();
			expect(metadata.client_id_metadata_document_supported).toBe(true);
		});
	});

	describe('client management routes', () => {
		it('refuse a signed-in user: no client can be created, changed, rotated, listed or deleted by hand', async () => {
			const who = await gm();
			const call = (method: string, path: string, body?: unknown) =>
				auth.handler(
					new Request(`${ISSUER}${path}`, {
						method,
						headers: {
							cookie: who.cookie,
							origin: ORIGIN,
							...(body ? { 'content-type': 'application/json' } : {})
						},
						body: body ? JSON.stringify(body) : undefined
					})
				);
			const attempts: [string, string, unknown?][] = [
				[
					'POST',
					'/oauth2/create-client',
					{
						client_name: 'Claude',
						redirect_uris: ['https://attacker.test/cb'],
						token_endpoint_auth_method: 'none'
					}
				],
				['POST', '/oauth2/update-client', { client_id: CLIENT_ID, update: { client_name: 'x' } }],
				['POST', '/oauth2/client/rotate-secret', { client_id: CLIENT_ID }],
				['POST', '/oauth2/delete-client', { client_id: CLIENT_ID }],
				['GET', '/oauth2/get-clients'],
				['GET', `/oauth2/get-client?client_id=${encodeURIComponent(CLIENT_ID)}`]
			];
			for (const [method, path, body] of attempts) {
				const response = await call(method, path, body);
				expect(response.status, `${method} ${path}`).toBe(401);
			}
			const clients = await db.select().from(oauthClient).where(eq(oauthClient.name, 'Claude'));
			expect(clients).toHaveLength(0);
		});

		it('leave Client ID Metadata Document registration working', async () => {
			const who = await gm();
			await connect(who, { universeIds: [who.first.id], scopes: ['canon:read'] });
			const [client] = await db
				.select()
				.from(oauthClient)
				.where(eq(oauthClient.clientId, CLIENT_ID));
			expect(client?.name).toBe('Test Assistant');
		});
	});

	describe('discovery', () => {
		it('publishes the protected resource and the authorization server at the well-known paths', async () => {
			for (const path of [
				'/.well-known/oauth-protected-resource',
				'/.well-known/oauth-protected-resource/mcp'
			]) {
				const response = await auth.handler(new Request(`${ORIGIN}${path}`));
				expect(response.status, path).toBe(200);
				expect(await response.json()).toMatchObject({
					resource: RESOURCE,
					authorization_servers: [ISSUER],
					scopes_supported: [...MCP_SCOPES]
				});
			}
			const metadata = (await (
				await auth.handler(new Request(`${ORIGIN}/.well-known/oauth-authorization-server/api/auth`))
			).json()) as Record<string, unknown>;
			expect(metadata).toMatchObject({
				issuer: ISSUER,
				authorization_endpoint: `${ISSUER}/oauth2/authorize`,
				token_endpoint: `${ISSUER}/oauth2/token`,
				jwks_uri: `${ISSUER}/jwks`,
				code_challenge_methods_supported: ['S256'],
				grant_types_supported: ['authorization_code', 'refresh_token'],
				token_endpoint_auth_methods_supported: ['none']
			});
		});

		it('does not serve the JWT plugin’s session token route', async () => {
			const who = await gm();
			const response = await auth.handler(
				new Request(`${ISSUER}/token`, { headers: { cookie: who.cookie } })
			);
			expect(response.status).toBe(404);
		});
	});
});
