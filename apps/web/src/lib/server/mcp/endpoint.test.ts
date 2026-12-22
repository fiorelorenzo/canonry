/**
 * LOR-1315: `/mcp` as an assistant meets it. Everything is real but the network: Better Auth on the
 * test database signs the access tokens, `withMcpAuth` verifies them, the SDK's own `Client` speaks
 * the protocol to the endpoint (its `fetch` is the endpoint function, so no socket), and the tools
 * run against Postgres. A token is minted with the provider's own key for a user, a client and the
 * scopes under test, and the grants are real `mcp_grant` rows; the authorization-code flow that
 * hands a client such a token is `oauth-flow.test.ts`, and the same flow against a running server is
 * `apps/web/scripts/mcp-client-e2e.mjs`.
 *
 * What it holds, per the card: the 401 and 403 shapes, which tools a connection is offered, that a
 * universe it was not handed is unreachable however it is named, that the per-connection limit
 * counts what the database says and so survives the process, and that every call is recorded
 * without a word of the canon.
 */
import { randomUUID } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import {
	closeDb,
	createDb,
	createEntity,
	MCP_SCOPES,
	eq,
	inArray,
	replaceMcpGrants,
	revokeMcpGrants,
	sql,
	type Db
} from '@canonry/db';
import {
	entity,
	mcpCall,
	mcpGrant,
	oauthClient,
	proposal,
	universe,
	user as userTable,
	type McpCallOutcome
} from '@canonry/db/schema';
import { createAuth, type Auth } from '#lib/server/auth.ts';
import { env } from '#lib/server/runtime-env.ts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mcpResource, type McpRateLimits } from './config.js';
import { MCP_INTERNAL_MESSAGE } from '@canonry/tools/mcp';
import { createMcpEndpoint } from './endpoint.js';
import { IMPORT_TOOL_NAMES } from '@canonry/tools';

const ORIGIN = 'https://canonry.test';
const ISSUER = `${ORIGIN}/api/auth`;
const RESOURCE = mcpResource(ORIGIN);
const CLIENT_ID = 'https://endpoint-assistant.test/client.json';
const CLIENT_NAME = 'Test Assistant';
/** A name nobody would put in a usage row: it stands for canon text in the "no canon text" check. */
const CANON_SECRET = 'Zephyrine Quillfeather';

const LIMITS: McpRateLimits = { windowSeconds: 60, callsPerWindow: 100, proposalsPerWindow: 100 };

interface Gm {
	userId: string;
	first: { id: string; slug: string };
	second: { id: string; slug: string };
}

describe('the /mcp endpoint (LOR-1315)', () => {
	let db: Db;
	/** One connection of its own, because a session-scoped advisory lock on a pool means nothing. */
	let lockDb: Db;
	let auth: Auth;
	const open: Client[] = [];
	/** Everything this file creates, deleted in `afterAll`: `canon-save.test.ts`'s backfill sweeps
	 * act on every universe in the shared database, and entity-bearing universes left behind by
	 * this file are work for them to drain. */
	const createdUsers: string[] = [];

	beforeAll(async () => {
		// The `model_config` lock the other files that touch backfills take (`canon-save.test.ts`,
		// `import-similarity.test.ts`): while this file holds it `canon-save.test.ts` is not in the
		// middle of a model swap, and the other way round. 120s because `canon-save.test.ts` holds
		// it for about 13.5s of its run and a hook that waits past the timeout fails the file.
		lockDb = createDb(env.DATABASE_URL ?? '', { max: 1 });
		await lockDb.execute(sql`select pg_advisory_lock(hashtext('model_config'), 0)`);
		db = createDb(env.DATABASE_URL ?? '', { max: 4 });
		auth = createAuth({
			baseURL: ORIGIN,
			origin: ORIGIN,
			fetchClientMetadataResource: async () => new Response('not found', { status: 404 })
		});
		await db
			.insert(oauthClient)
			.values({
				id: randomUUID(),
				clientId: CLIENT_ID,
				name: CLIENT_NAME,
				redirectUris: ['http://127.0.0.1:8123/callback'],
				clientDiscoveryId: 'cimd'
			})
			.onConflictDoNothing();
	}, 120_000);

	afterEach(async () => {
		await Promise.all(open.splice(0).map((client) => client.close()));
	});

	afterAll(async () => {
		// Rows that point at the users first (`mcp_call` unlinks rather than cascades), then the
		// worlds (their entries, proposals and grants cascade), then the people and the client.
		if (createdUsers.length > 0) {
			await db.delete(mcpCall).where(inArray(mcpCall.userId, createdUsers));
			await db.delete(universe).where(inArray(universe.ownerUserId, createdUsers));
			await db.delete(userTable).where(inArray(userTable.id, createdUsers));
		}
		await db.delete(oauthClient).where(eq(oauthClient.clientId, CLIENT_ID));
		await closeDb(db);
		await lockDb.execute(sql`select pg_advisory_unlock(hashtext('model_config'), 0)`);
		await closeDb(lockDb);
	});

	function endpoint(limits: McpRateLimits = LIMITS, database: Db = db) {
		return createMcpEndpoint({
			auth,
			db: database,
			resource: RESOURCE,
			origin: ORIGIN,
			limits,
			retrieval: () => null
		});
	}

	/** A signed-up GM who owns two worlds, each with one entry whose name is in the other's list
	 * of things the first must never see. */
	async function gm(): Promise<Gm> {
		// A row, not a sign-up: the token below is minted with the provider's own key, nothing here
		// signs in, and hashing a password for each of two dozen users would only add CPU to a suite
		// whose timing-sensitive neighbours run beside it.
		const userId = randomUUID();
		createdUsers.push(userId);
		await db
			.insert(userTable)
			.values({ id: userId, name: 'A Game Master', email: `gm-${userId}@canonry.invalid` });
		const make = async (name: string, entry: string) => {
			const [row] = await db
				.insert(universe)
				.values({
					ownerUserId: userId,
					name,
					slug: `${name.toLowerCase()}-${randomUUID().slice(0, 8)}`,
					kind: 'homebrew',
					assistantsAllowed: true
				})
				.returning();
			await createEntity(db, { universeId: row!.id, name: entry, type: 'character' });
			return { id: row!.id, slug: row!.slug };
		};
		return {
			userId,
			first: await make('Valdoria', CANON_SECRET),
			second: await make('Ashmark', 'Borin Stoneheart')
		};
	}

	/** An access token for `who` and the client, carrying `scope`, with the grants `grants` says. */
	async function connect(
		who: Gm,
		grants: { universes: string[]; scopes: string[] },
		tokenScope = grants.scopes.join(' ')
	): Promise<string> {
		await replaceMcpGrants(db, {
			userId: who.userId,
			clientId: CLIENT_ID,
			universeIds: grants.universes,
			scopes: grants.scopes
		});
		const now = Math.floor(Date.now() / 1000);
		const { token } = await auth.api.signJWT({
			body: {
				payload: {
					iss: ISSUER,
					aud: RESOURCE,
					sub: who.userId,
					azp: CLIENT_ID,
					scope: tokenScope,
					iat: now,
					exp: now + 900,
					jti: randomUUID()
				}
			}
		});
		return token;
	}

	async function clientFor(
		token: string,
		serve: (request: Request) => Promise<Response> = endpoint(),
		mode: 'auto' | 'legacy' = 'auto'
	): Promise<Client> {
		const transport = new StreamableHTTPClientTransport(new URL(RESOURCE), {
			fetch: (url, init) => serve(new Request(url, init)),
			requestInit: { headers: { authorization: `Bearer ${token}` } }
		});
		const client = new Client(
			{ name: 'test-harness', version: '1.0.0' },
			{ versionNegotiation: { mode } }
		);
		await client.connect(transport);
		open.push(client);
		return client;
	}

	function post(token: string | null, headers: Record<string, string> = {}, body = '{}') {
		return endpoint()(
			new Request(RESOURCE, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					accept: 'application/json, text/event-stream',
					...(token ? { authorization: `Bearer ${token}` } : {}),
					...headers
				},
				body
			})
		);
	}

	const text = (result: { content?: unknown }) =>
		Array.isArray(result.content)
			? result.content
					.map((block) => (typeof block?.text === 'string' ? block.text : ''))
					.join('\n')
			: '';

	async function usage(userId: string) {
		return db.select().from(mcpCall).where(eq(mcpCall.userId, userId)).orderBy(mcpCall.createdAt);
	}

	describe('who may reach it', () => {
		it('answers no token, and a token that does not verify, with the 401 that starts the flow', async () => {
			for (const token of [null, 'not-a-jwt']) {
				const response = await post(token);
				expect(response.status).toBe(401);
				const challenge = response.headers.get('www-authenticate') ?? '';
				expect(challenge).toMatch(/^Bearer /);
				expect(challenge).toContain('resource_metadata=');
				expect(challenge).toContain('/.well-known/oauth-protected-resource/mcp');
			}
			expect((await post('not-a-jwt')).headers.get('www-authenticate')).toContain('invalid_token');
		});

		it('answers a verified token that carries no canon scope with 403 insufficient_scope', async () => {
			const who = await gm();
			const token = await connect(
				who,
				{ universes: [who.first.id], scopes: ['canon:read'] },
				'offline_access'
			);
			const response = await post(token);
			expect(response.status).toBe(403);
			expect(response.headers.get('www-authenticate')).toContain('insufficient_scope');
		});

		it('refuses a request whose Origin is not this deployment’s, before it reads the token', async () => {
			const who = await gm();
			const token = await connect(who, { universes: [who.first.id], scopes: ['canon:read'] });
			const foreign = await post(token, { origin: 'https://evil.example' });
			expect(foreign.status).toBe(403);
			// The deployment’s own origin, and no Origin at all (an assistant’s server), pass.
			expect((await post(token, { origin: ORIGIN })).status).not.toBe(403);
			expect((await post(token)).status).not.toBe(403);
		});

		it('is a POST endpoint: a GET or DELETE with a good token is not served, and one without is a 401', async () => {
			const who = await gm();
			const token = await connect(who, { universes: [who.first.id], scopes: ['canon:read'] });
			for (const method of ['GET', 'DELETE']) {
				const response = await endpoint()(
					new Request(RESOURCE, { method, headers: { authorization: `Bearer ${token}` } })
				);
				expect(response.status, method).toBe(405);
				expect(response.headers.get('content-type') ?? '').not.toContain('text/event-stream');
				expect((await endpoint()(new Request(RESOURCE, { method }))).status, method).toBe(401);
			}
		});
	});

	describe('the protocol', () => {
		it('speaks revision 2026-07-28 to a client that asks for it, statelessly', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, { universes: [who.first.id], scopes: ['canon:read'] })
			);
			expect(client.getNegotiatedProtocolVersion()).toBe('2026-07-28');
			expect(client.getServerVersion()?.name).toBe('canonry');
			// No session: nothing in a response names one, so any replica can answer any request.
			const response = await post(
				await connect(who, { universes: [who.first.id], scopes: ['canon:read'] })
			);
			expect(response.headers.get('mcp-session-id')).toBeNull();
		});

		it('still serves a client that only knows the 2025 handshake, from the same tools', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, { universes: [who.first.id], scopes: ['canon:read'] }),
				endpoint(),
				'legacy'
			);
			expect(client.getNegotiatedProtocolVersion()).not.toBe('2026-07-28');
			const result = await client.callTool({ name: 'list_entries', arguments: {} });
			expect(result.isError).toBeFalsy();
			expect(JSON.stringify(result.structuredContent)).toContain(CANON_SECRET);
		});
	});

	describe('which tools it offers', () => {
		it('never offers or runs an import tool, whatever a grant row or a token says (LOR-1244)', async () => {
			const who = await gm();
			const all = [...MCP_SCOPES, 'import:job'];
			// The writer of grants refuses the scope.
			await expect(connect(who, { universes: [who.first.id], scopes: all })).rejects.toThrow(
				'import:job'
			);
			// A grant row that holds it anyway, and a signed token that claims it.
			const token = await connect(
				who,
				{ universes: [who.first.id], scopes: [...MCP_SCOPES] },
				all.join(' ')
			);
			await db.update(mcpGrant).set({ scopes: all }).where(eq(mcpGrant.userId, who.userId));

			const client = await clientFor(token);
			const offered = (await client.listTools()).tools.map((tool) => tool.name);
			expect(offered).toContain('get_entry');
			expect(IMPORT_TOOL_NAMES.filter((name) => offered.includes(name))).toEqual([]);
			for (const name of IMPORT_TOOL_NAMES) {
				const outcome = await client
					.callTool({ name, arguments: { path: '' } })
					.then((result) => result.isError === true)
					.catch(() => true);
				expect(outcome, name).toBe(true);
			}

			// A token with nothing but that scope is no connection at all.
			const only = await connect(
				who,
				{ universes: [who.first.id], scopes: ['canon:read'] },
				'import:job'
			);
			expect((await post(only)).status).toBe(403);
		});

		it('lists only the tools the granted scopes allow, and says each takes a universe', async () => {
			const who = await gm();
			const reader = await clientFor(
				await connect(who, { universes: [who.first.id], scopes: ['canon:read'] })
			);
			const read = (await reader.listTools()).tools;
			const names = read.map((tool) => tool.name).sort();
			expect(names).toContain('list_universes');
			expect(names).toContain('get_entry');
			expect(names).toContain('search_canon');
			expect(names.filter((name) => name.startsWith('propose_'))).toEqual([]);

			const both = await clientFor(
				await connect(who, {
					universes: [who.first.id],
					scopes: ['canon:read', 'canon:propose']
				})
			);
			const all = (await both.listTools()).tools;
			expect(all.map((tool) => tool.name)).toEqual(
				expect.arrayContaining(['propose_entry', 'propose_edit', 'propose_claim'])
			);

			for (const tool of all.filter((candidate) => candidate.name !== 'list_universes')) {
				const properties = tool.inputSchema.properties as Record<string, unknown>;
				expect(Object.keys(properties), tool.name).toContain('universe');
				// Optional: a connection that reaches one world need not name it.
				expect(tool.inputSchema.required ?? [], tool.name).not.toContain('universe');
				expect(tool.outputSchema, `${tool.name} publishes what it returns`).toBeTruthy();
			}
			// The hints the registry declares are the hints a client sees.
			const getEntry = all.find((tool) => tool.name === 'get_entry');
			expect(getEntry?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
			expect(all.find((tool) => tool.name === 'propose_entry')?.annotations).toMatchObject({
				readOnlyHint: false
			});
		});

		it('does not know a tool whose scope the connection was never granted', async () => {
			const who = await gm();
			const reader = await clientFor(
				await connect(who, { universes: [who.first.id], scopes: ['canon:read'] })
			);
			const outcome = await reader
				.callTool({
					name: 'propose_entry',
					arguments: { name: 'x', kind: 'place', body: 'x', summary: 'x', evidence: [] }
				})
				.then(
					(result) => ({ isError: result.isError === true, message: text(result) }),
					(error: Error) => ({ isError: true, message: error.message })
				);
			expect(outcome.isError).toBe(true);
			expect(outcome.message).toMatch(/propose_entry/);
			expect(await db.select().from(proposal).where(eq(proposal.universeId, who.first.id))).toEqual(
				[]
			);
		});
	});

	describe('which universe a call is about', () => {
		it('defaults to the one world a connection reaches, and reads only that one', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, { universes: [who.first.id], scopes: ['canon:read'] })
			);
			const result = await client.callTool({ name: 'list_entries', arguments: {} });
			expect(result.isError).toBeFalsy();
			const names = JSON.stringify(result.structuredContent);
			expect(names).toContain(CANON_SECRET);
			expect(names).not.toContain('Borin Stoneheart');
		});

		it('wants a world named when the connection reaches several, and lists them', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, {
					universes: [who.first.id, who.second.id],
					scopes: ['canon:read']
				})
			);
			const unnamed = await client.callTool({ name: 'list_entries', arguments: {} });
			expect(unnamed.isError).toBe(true);
			expect(text(unnamed)).toContain(who.first.slug);
			expect(text(unnamed)).toContain(who.second.slug);

			const second = await client.callTool({
				name: 'list_entries',
				arguments: { universe: who.second.slug }
			});
			expect(second.isError).toBeFalsy();
			expect(JSON.stringify(second.structuredContent)).toContain('Borin Stoneheart');
			expect(JSON.stringify(second.structuredContent)).not.toContain(CANON_SECRET);

			const listed = await client.callTool({ name: 'list_universes', arguments: {} });
			expect(
				(listed.structuredContent as { universes: { slug: string }[] }).universes
					.map((u) => u.slug)
					.sort()
			).toEqual([who.first.slug, who.second.slug].sort());
		});

		it('answers a world that was not handed over exactly as one that does not exist', async () => {
			const who = await gm();
			const stranger = await gm();
			const client = await clientFor(
				await connect(who, { universes: [who.first.id], scopes: ['canon:read'] })
			);
			const refusals = [];
			for (const universe of [
				who.second.slug, // theirs, never handed over
				who.second.id,
				stranger.first.slug, // somebody else’s
				`nowhere-${randomUUID()}`
			]) {
				const result = await client.callTool({ name: 'list_entries', arguments: { universe } });
				expect(result.isError, universe).toBe(true);
				refusals.push(text(result));
			}
			expect(new Set(refusals).size).toBe(1);
			expect(refusals[0]).not.toContain(CANON_SECRET);
			expect(refusals[0]).not.toContain('Borin Stoneheart');
		});

		it('checks the scope in the universe the call names, not in some other one', async () => {
			const who = await gm();
			// Read in both worlds, but the grant rows are replaced per client: the token below is
			// minted after the rows that say propose belongs to the first world alone.
			const token = await connect(who, {
				universes: [who.first.id, who.second.id],
				scopes: ['canon:read', 'canon:propose']
			});
			const client = await clientFor(token);
			const call = (universe: string) =>
				client.callTool({
					name: 'propose_entry',
					arguments: {
						universe,
						name: 'The Quiet Ferry',
						kind: 'place',
						body: 'A ferry that crosses at night.',
						summary: 'The assistant read about it in a session note.',
						evidence: [
							{
								type: 'source',
								source: 'Session 4 notes',
								quote: 'They crossed on the quiet ferry.'
							}
						]
					}
				});
			expect((await call(who.first.slug)).isError).toBeFalsy();
			// Narrow the second world to read only, as settings will; the next call sees it at once.
			await db.execute(
				`update mcp_grant set scopes = '{canon:read}' where user_id = '${who.userId}' and universe_id = '${who.second.id}'`
			);
			const refused = await call(who.second.slug);
			expect(refused.isError).toBe(true);
			expect(text(refused)).toContain('canon:propose');
		});
	});

	describe('the world’s switch and revocation (LOR-1250)', () => {
		const allow = (worldId: string, allowed: boolean) =>
			db.update(universe).set({ assistantsAllowed: allowed }).where(eq(universe.id, worldId));
		const proposeFerry = (client: Client, slug?: string) =>
			client.callTool({
				name: 'propose_entry',
				arguments: {
					...(slug ? { universe: slug } : {}),
					name: 'The Quiet Ferry',
					kind: 'place',
					body: 'A ferry that crosses at night.',
					summary: 'The assistant read about it in a session note.',
					evidence: [
						{ type: 'source', source: 'Session 4 notes', quote: 'They crossed on the quiet ferry.' }
					]
				}
			});

		it('refuses every call of a connected client while the switch is off, and serves again once on', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, {
					universes: [who.first.id],
					scopes: ['canon:read', 'canon:propose']
				})
			);
			await allow(who.first.id, false);

			for (const result of [
				await client.callTool({ name: 'list_entries', arguments: {} }),
				await client.callTool({ name: 'list_entries', arguments: { universe: who.first.slug } }),
				await proposeFerry(client),
				await client.callTool({ name: 'list_universes', arguments: {} })
			]) {
				expect(result.isError).toBe(true);
				expect(text(result)).toContain('switched off');
				expect(JSON.stringify(result)).not.toContain(CANON_SECRET);
			}
			expect(await db.select().from(proposal).where(eq(proposal.universeId, who.first.id))).toEqual(
				[]
			);
			expect((await usage(who.userId)).map((row) => [row.outcome, row.errorCode])).toEqual(
				Array(4).fill(['refused', 'universe_switched_off'])
			);

			await allow(who.first.id, true);
			expect((await client.callTool({ name: 'list_entries', arguments: {} })).isError).toBeFalsy();
		});

		it('leaves the other worlds of the same client working, and does not list the one that is off', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, {
					universes: [who.first.id, who.second.id],
					scopes: ['canon:read']
				})
			);
			await allow(who.first.id, false);

			const listed = await client.callTool({ name: 'list_universes', arguments: {} });
			expect(
				(listed.structuredContent as { universes: { slug: string }[] }).universes.map((u) => u.slug)
			).toEqual([who.second.slug]);
			const off = await client.callTool({
				name: 'list_entries',
				arguments: { universe: who.first.slug }
			});
			expect(off.isError).toBe(true);
			expect(text(off)).toContain('switched off');
			// The call that names no world is not moved onto the one left: it was ambiguous, and stays so.
			const unnamed = await client.callTool({ name: 'list_entries', arguments: {} });
			expect(unnamed.isError).toBe(true);
			expect(text(unnamed)).toContain(who.second.slug);
			const on = await client.callTool({
				name: 'list_entries',
				arguments: { universe: who.second.slug }
			});
			expect(on.isError, text(on)).toBeFalsy();
			expect(JSON.stringify(on.structuredContent)).toContain('Borin Stoneheart');
		});

		it('takes no proposal while writing is stopped, and still reads', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, {
					universes: [who.first.id],
					scopes: ['canon:read', 'canon:propose']
				})
			);
			await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, who.first.id));

			const filed = await proposeFerry(client);

			expect(filed.isError).toBe(true);
			expect(text(filed)).toContain('Writing is switched off');
			expect(await db.select().from(proposal).where(eq(proposal.universeId, who.first.id))).toEqual(
				[]
			);
			expect((await client.callTool({ name: 'list_entries', arguments: {} })).isError).toBeFalsy();
			expect((await usage(who.userId)).map((row) => [row.outcome, row.errorCode])).toEqual([
				['refused', 'writing_switched_off'],
				['ok', null]
			]);
		});

		it('answers 401 to a client whose only world was revoked', async () => {
			const who = await gm();
			const token = await connect(who, { universes: [who.first.id], scopes: ['canon:read'] });
			await allow(who.first.id, false);
			// Switched off is not revoked: the connection stands.
			expect((await post(token)).status).not.toBe(401);

			await revokeMcpGrants(db, {
				userId: who.userId,
				clientId: CLIENT_ID,
				universeId: who.first.id
			});
			const response = await post(token);
			expect(response.status).toBe(401);
			expect(response.headers.get('www-authenticate')).toContain('invalid_token');
		});
	});

	describe('what a proposal over MCP looks like', () => {
		it('files a pending proposal with the client’s name as its origin and changes no canon', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, {
					universes: [who.first.id],
					scopes: ['canon:read', 'canon:propose']
				})
			);
			const before = await db
				.select({ id: entity.id })
				.from(entity)
				.where(eq(entity.universeId, who.first.id));

			const filed = await client.callTool({
				name: 'propose_entry',
				arguments: {
					name: 'The Quiet Ferry',
					kind: 'place',
					body: 'A ferry that crosses the Sable Strait at night.',
					summary: 'Session 4 mentions a ferry nobody had written down.',
					evidence: [
						{ type: 'source', source: 'Session 4 notes', quote: 'They crossed on the quiet ferry.' }
					]
				}
			});
			expect(filed.isError, text(filed)).toBeFalsy();

			const rows = await db.select().from(proposal).where(eq(proposal.universeId, who.first.id));
			expect(rows).toHaveLength(1);
			expect(rows[0]).toMatchObject({
				outcome: 'pending',
				origin: `mcp:${CLIENT_NAME}`,
				trigger: 'tool'
			});
			const after = await db
				.select({ id: entity.id })
				.from(entity)
				.where(eq(entity.universeId, who.first.id));
			expect(after.map((row) => row.id).sort()).toEqual(before.map((row) => row.id).sort());

			// And it is in the GM’s review queue, which the same assistant can read back.
			const queue = await client.callTool({ name: 'pending_proposals', arguments: {} });
			expect(queue.structuredContent).toMatchObject({
				proposals: [{ id: rows[0]!.id, origin: `mcp:${CLIENT_NAME}`, kind: 'draft_entity' }]
			});
		});
	});

	describe('the per-connection limit', () => {
		const tight: McpRateLimits = { windowSeconds: 60, callsPerWindow: 3, proposalsPerWindow: 1 };

		it('turns a connection away over its calls, says when to come back, and counts only what it served', async () => {
			const who = await gm();
			const token = await connect(who, { universes: [who.first.id], scopes: ['canon:read'] });
			const client = await clientFor(token, endpoint(tight));
			for (let i = 0; i < 3; i++) {
				expect(
					(await client.callTool({ name: 'list_entries', arguments: {} })).isError
				).toBeFalsy();
			}
			const limited = await client.callTool({ name: 'list_entries', arguments: {} });
			expect(limited.isError).toBe(true);
			expect(text(limited)).toMatch(/Wait \d+ seconds/);
			// Asking again does not extend the lockout: the refused call was not counted.
			const again = await client.callTool({ name: 'list_entries', arguments: {} });
			expect(again.isError).toBe(true);
			// A call the limit turns away writes no row: a flood the limiter refuses must not grow the
			// table it scans, and the three that were served are all it holds.
			const rows = await usage(who.userId);
			expect(rows.map((row) => [row.tool, row.outcome])).toEqual(
				Array.from({ length: 3 }, () => ['list_entries', 'ok'])
			);
		});

		it('holds across a restart, because the count is the usage record and not memory', async () => {
			const who = await gm();
			const token = await connect(who, { universes: [who.first.id], scopes: ['canon:read'] });
			const before = await clientFor(token, endpoint(tight));
			for (let i = 0; i < 3; i++) await before.callTool({ name: 'list_entries', arguments: {} });

			// A new process: a new endpoint over the same database knows nothing but what it records.
			const restarted = await clientFor(token, endpoint(tight));
			const result = await restarted.callTool({ name: 'list_entries', arguments: {} });
			expect(result.isError).toBe(true);
			expect(text(result)).toMatch(/Wait \d+ seconds/);
		});

		it('lets a call through once the ones that counted are older than the window', async () => {
			const who = await gm();
			const token = await connect(who, { universes: [who.first.id], scopes: ['canon:read'] });
			const old = new Date(Date.now() - 5 * 60_000);
			await db.insert(mcpCall).values(
				Array.from({ length: 10 }, () => ({
					userId: who.userId,
					clientId: CLIENT_ID,
					tool: 'list_entries',
					outcome: 'ok' as McpCallOutcome,
					durationMs: 5,
					createdAt: old
				}))
			);
			const client = await clientFor(token, endpoint(tight));
			expect((await client.callTool({ name: 'list_entries', arguments: {} })).isError).toBeFalsy();
		});

		it('keeps proposals on a lower limit than reads, and one connection’s calls off another’s', async () => {
			const who = await gm();
			const other = await gm();
			const grants = { scopes: ['canon:read', 'canon:propose'] };
			const mine = await clientFor(
				await connect(who, { universes: [who.first.id], ...grants }),
				endpoint(tight)
			);
			const theirs = await clientFor(
				await connect(other, { universes: [other.first.id], ...grants }),
				endpoint(tight)
			);
			const propose = (client: Client, name: string) =>
				client.callTool({
					name: 'propose_entry',
					arguments: {
						name,
						kind: 'place',
						body: 'A place.',
						summary: 'Seen in a session.',
						evidence: [
							{
								type: 'source',
								source: 'Session 4 notes',
								quote: 'They went to the place at dawn.'
							}
						]
					}
				});
			expect((await propose(mine, 'First Place')).isError).toBeFalsy();
			const second = await propose(mine, 'Second Place');
			expect(second.isError).toBe(true);
			expect(text(second)).toMatch(/1 proposals?/);
			// Reads are on their own budget, which proposals use too; one is spent, two remain.
			expect((await mine.callTool({ name: 'list_entries', arguments: {} })).isError).toBeFalsy();
			// Somebody else’s connection is untouched.
			expect((await propose(theirs, 'Their Place')).isError).toBeFalsy();
		});

		it('holds exactly under a burst of parallel calls: only the budget’s worth is served', async () => {
			const who = await gm();
			const budget: McpRateLimits = {
				windowSeconds: 60,
				callsPerWindow: 100,
				proposalsPerWindow: 20
			};
			const client = await clientFor(
				await connect(who, {
					universes: [who.first.id],
					scopes: ['canon:read', 'canon:propose']
				}),
				endpoint(budget)
			);
			const results = await Promise.all(
				Array.from({ length: 100 }, (_, i) =>
					client.callTool({
						name: 'propose_entry',
						arguments: {
							name: `Burst Place ${i}`,
							kind: 'place',
							body: 'A place.',
							summary: 'Seen in a session.',
							evidence: [
								{ type: 'source', source: 'Notes', quote: 'They went to the place at dawn.' }
							]
						}
					})
				)
			);
			expect(results.filter((result) => !result.isError)).toHaveLength(20);
			expect(
				results
					.filter((result) => result.isError)
					.every((result) => /Wait \d+ seconds/.test(text(result)))
			).toBe(true);
			// The proposals that landed are the ones the budget allowed, and the table holds exactly
			// those calls: the 80 turned away wrote nothing.
			expect(
				await db
					.select({ id: proposal.id })
					.from(proposal)
					.where(eq(proposal.universeId, who.first.id))
			).toHaveLength(20);
			const rows = await usage(who.userId);
			expect(rows).toHaveLength(20);
			expect(rows.every((row) => row.outcome === 'ok')).toBe(true);
		}, 60_000);

		it.each(['auto', 'legacy'] as const)(
			'counts and records calls the SDK rejects itself, and limits them like any other (%s)',
			async (mode) => {
				const who = await gm();
				const client = await clientFor(
					await connect(who, { universes: [who.first.id], scopes: ['canon:read'] }),
					endpoint(tight),
					mode
				);
				const invalid = await client.callTool({ name: 'get_entry', arguments: { entry: 7 } });
				expect(invalid.isError).toBe(true);
				expect(text(invalid)).toContain('Invalid arguments for tool get_entry');
				// A tool the connection was not granted, and a name Canonry does not have.
				for (const name of ['propose_entry', CANON_SECRET]) {
					await expect(client.callTool({ name, arguments: {} })).rejects.toThrow();
				}

				const limited = await client.callTool({ name: 'get_entry', arguments: { entry: 7 } });
				expect(limited.isError).toBe(true);
				expect(text(limited)).toMatch(/Wait \d+ seconds/);

				expect(
					(await usage(who.userId)).map((row) => [row.tool, row.outcome, row.errorCode])
				).toEqual([
					['get_entry', 'tool_error', 'invalid_input'],
					['propose_entry', 'refused', 'unknown_tool'],
					['unknown', 'refused', 'unknown_tool']
				]);
			}
		);

		it('holds a burst of invalid calls to the budget, whatever shape the arguments are', async () => {
			const who = await gm();
			const token = await connect(who, { universes: [who.first.id], scopes: ['canon:read'] });
			const serve = endpoint({ windowSeconds: 60, callsPerWindow: 5, proposalsPerWindow: 5 });
			// Arguments that are not an object never get as far as the tool's schema.
			const call = (id: number) =>
				serve(
					new Request(RESOURCE, {
						method: 'POST',
						headers: {
							'content-type': 'application/json',
							accept: 'application/json, text/event-stream',
							authorization: `Bearer ${token}`
						},
						body: JSON.stringify({
							jsonrpc: '2.0',
							id,
							method: 'tools/call',
							params: { name: 'list_entries', arguments: 'all of them' }
						})
					})
				).then((response) => response.text());
			const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => call(i)));
			expect(answers.filter((answer) => /Wait \d+ seconds/.test(answer))).toHaveLength(15);
			const rows = await usage(who.userId);
			expect(rows.map((row) => row.outcome)).toEqual(Array.from({ length: 5 }, () => 'tool_error'));
		});

		it('records a call whose client went away as cancelled (LOR-1683)', async () => {
			const who = await gm();
			const token = await connect(who, { universes: [who.first.id], scopes: ['canon:read'] });
			const gone = new AbortController();
			const answer = endpoint()(
				new Request(RESOURCE, {
					method: 'POST',
					signal: gone.signal,
					headers: {
						'content-type': 'application/json',
						accept: 'application/json, text/event-stream',
						authorization: `Bearer ${token}`
					},
					body: JSON.stringify({
						jsonrpc: '2.0',
						id: 1,
						method: 'tools/call',
						params: { name: 'list_entries', arguments: {} }
					})
				})
			);
			gone.abort();
			await answer.catch(() => undefined);

			await vi.waitFor(async () =>
				expect((await usage(who.userId)).map((row) => [row.outcome, row.errorCode])).toEqual([
					['tool_error', 'cancelled']
				])
			);
		});

		it('refuses a batch that holds a tool call, so none runs uncounted', async () => {
			const who = await gm();
			const token = await connect(who, { universes: [who.first.id], scopes: ['canon:read'] });
			const response = await post(
				token,
				{},
				JSON.stringify([
					{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_entries' } }
				])
			);
			expect(response.status).toBe(400);
			expect(await usage(who.userId)).toEqual([]);
		});

		it('counts calls that are still running, so a burst of reads is held to the budget too', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, { universes: [who.first.id], scopes: ['canon:read'] }),
				endpoint({ windowSeconds: 60, callsPerWindow: 10, proposalsPerWindow: 5 })
			);
			const results = await Promise.all(
				Array.from({ length: 40 }, () => client.callTool({ name: 'list_entries', arguments: {} }))
			);
			expect(results.filter((result) => !result.isError)).toHaveLength(10);
			expect(await usage(who.userId)).toHaveLength(10);
		}, 60_000);
	});

	describe('when Canonry itself fails', () => {
		it('shows the model one fixed sentence and none of what the driver said, on every tool', async () => {
			const who = await gm();
			const token = await connect(who, {
				universes: [who.first.id],
				scopes: ['canon:read']
			});
			// Reads work (the token is verified, the grants read); admitting a call does not.
			const broken = new Proxy(db, {
				get(target, prop) {
					if (prop === 'transaction') {
						return () => {
							throw new Error('password authentication failed for user "canonry" at 10.0.0.7');
						};
					}
					return Reflect.get(target, prop, target);
				}
			});
			const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
			try {
				const client = await clientFor(token, endpoint(LIMITS, broken));
				for (const name of ['list_entries', 'list_universes']) {
					const result = await client.callTool({ name, arguments: {} });
					expect(result.isError, name).toBe(true);
					expect(text(result), name).toBe(MCP_INTERNAL_MESSAGE);
				}
				// What went wrong is in the server log, which the model never reads.
				expect(JSON.stringify(logged.mock.calls.map((call) => String(call[1])))).toContain(
					'password authentication failed'
				);
			} finally {
				logged.mockRestore();
			}
		});
	});

	describe('the usage record', () => {
		it('records who, which client, which tool, which world, how long and how it ended', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, {
					universes: [who.first.id, who.second.id],
					scopes: ['canon:read', 'canon:propose']
				})
			);
			await client.callTool({ name: 'list_entries', arguments: { universe: who.first.slug } });
			await client.callTool({ name: 'list_entries', arguments: {} }); // refused: which world?
			await client.callTool({
				name: 'get_entry',
				arguments: { universe: who.second.slug, entry: 'no-such-entry' }
			}); // the tool says not found
			await client.callTool({ name: 'list_universes', arguments: {} });

			const rows = await usage(who.userId);
			expect(rows.map((row) => [row.tool, row.outcome, row.errorCode])).toEqual([
				['list_entries', 'ok', null],
				['list_entries', 'refused', 'universe_required'],
				['get_entry', 'tool_error', 'not_found'],
				['list_universes', 'ok', null]
			]);
			expect(rows.map((row) => row.universeId)).toEqual([who.first.id, null, who.second.id, null]);
			for (const row of rows) {
				expect(row.clientId).toBe(CLIENT_ID);
				expect(row.clientName).toBe(CLIENT_NAME);
				expect(row.durationMs).toBeGreaterThanOrEqual(0);
				expect(row.createdAt).toBeInstanceOf(Date);
			}
		});

		it('holds no canon text: not an argument, not a result, not an error message', async () => {
			const who = await gm();
			const client = await clientFor(
				await connect(who, {
					universes: [who.first.id],
					scopes: ['canon:read', 'canon:propose']
				})
			);
			await client.callTool({ name: 'list_entries', arguments: { nameContains: 'Zephyrine' } });
			await client.callTool({ name: 'get_entry', arguments: { entry: CANON_SECRET } });
			await client.callTool({
				name: 'get_entry',
				arguments: { entry: `no entry called ${CANON_SECRET}` }
			});
			await client.callTool({
				name: 'propose_entry',
				arguments: {
					name: 'Quillfeather Hall',
					kind: 'place',
					body: `The hall of ${CANON_SECRET}.`,
					summary: `About ${CANON_SECRET}.`,
					evidence: [{ type: 'source', source: 'Notes', quote: `${CANON_SECRET} built the hall.` }]
				}
			});
			const rows = await usage(who.userId);
			expect(rows.length).toBeGreaterThanOrEqual(4);
			const everything = JSON.stringify(rows);
			expect(everything).not.toContain('Zephyrine');
			expect(everything).not.toContain('Quillfeather');
		});
	});
});
