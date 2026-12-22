/**
 * LOR-1316: one contract suite for the two adapters of `@canonry/tools`. Every tool of `ALL_TOOLS`
 * is called with the same input, in the same world, through
 *
 * - the AI SDK adapter, in process (`toAiSdkTools`, what the Loremaster runs), and
 * - the MCP adapter, over HTTP, through the official MCP SDK client,
 *
 * and the two answers are compared structurally: the same payload, the same refusal (the code and
 * the words), the same output schema, the same proposal written. The calls are `contract-cases.ts`,
 * and the suite fails when a tool has none, so a tool added to the registry cannot ship unchecked.
 *
 * **How the MCP side is served.** The GM side is the real `/mcp` handler (`createMcpEndpoint`)
 * behind a Node HTTP server on a loopback port: a bearer token signed with Better Auth's own key
 * for a user, a client and real `mcp_grant` rows, then the gate, the rate limit and the usage
 * record all run as in production. Only the network is local. The route file
 * (`src/routes/mcp/+server.ts`) is a thin wrapper over `createMcpEndpoint`, so the handler under
 * test is the one the route serves.
 *
 * The table side (somebody who is not the GM) cannot be reached through that handler: a grant
 * exists only for a world its user owns (`liveMcpGrants`, `ownedBy`), so the gate always
 * resolves the owner. That audience is served by the MCP adapter itself (`registerMcpTools`) on a
 * second in-process Streamable HTTP server with a gate that hands the tools a viewer's context,
 * which is the one thing the host decides and the adapter has to pass through untouched. When a
 * non-owner can hold a grant, this second server goes and the real one takes both audiences.
 *
 * **What is allowed to differ**, each pinned by a test below (not just listed) and by B112 of
 * `docs/design/DECISIONS.md`:
 *
 * 1. The `universe` argument: the MCP view of a tool's input is the AI SDK's plus one optional
 *    string, which the adapter takes out before the tool sees it.
 * 2. `list_universes`, which only the MCP host adds and which has no AI SDK counterpart.
 * 3. A call whose input does not satisfy the tool's schema: the MCP SDK checks arguments before
 *    the adapter runs and answers in its own words ("Input validation error: Invalid arguments
 *    for tool X: field: reason"), while the AI SDK path gives the tool's `invalid_input`
 *    ("X: ✖ reason → at field"). Both refuse and both name the field; the MCP call never reaches
 *    the host's gate, though the host has already counted and recorded it. A value the schema
 *    allows and the world does not (an unknown kind, a quote not in the text) is the tool's own
 *    refusal and reads the same both ways.
 * 4. A failure nobody planned: the AI SDK path rejects with what was thrown, the MCP path shows
 *    the model a fixed sentence and logs the rest (`MCP_INTERNAL_MESSAGE`).
 * 5. The origin on a proposal and the locale are the host's, not the adapter's: the contexts here
 *    carry the origin `/mcp` computes for this client, so a proposal reads the same both ways, and
 *    the Loremaster's own `loremaster` origin is not a difference an adapter makes.
 * 6. How the code of a refusal travels: in process it is `ToolError.code`; over MCP the wire
 *    carries the words only (`isError` and the text) and the code is the one recorded for the call.
 * 7. The JSON Schema dialect: the AI SDK writes draft-07 and closes an input object
 *    (`additionalProperties: false`), the MCP SDK writes 2020-12, leaves input open and gives a
 *    root with no `type` (a union) `type: "object"`. What each says about each field is the same.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler, McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import {
	and,
	closeDb,
	createDb,
	desc,
	eq,
	inArray,
	replaceMcpGrants,
	sql,
	type Db
} from '@canonry/db';
import {
	mcpCall,
	mcpOrigin,
	oauthClient,
	proposal,
	proposalPlan,
	universe,
	universeMember,
	user as userTable
} from '@canonry/db/schema';
import { negotiateLocale } from '@canonry/lang';
import { ALL_TOOLS, ToolError, type AnyToolDefinition, type ToolContext } from '@canonry/tools';
import { toAiSdkTools } from '@canonry/tools/ai-sdk';
import {
	MCP_INTERNAL_MESSAGE,
	UNIVERSE_ARGUMENT,
	registerMcpTools,
	type McpCallGate,
	type McpToolResult
} from '@canonry/tools/mcp';
import { seedWorld, unique, type World } from '@canonry/tools/testing';
import { asSchema } from 'ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuth, type Auth } from '#lib/server/auth.ts';
import { env } from '#lib/server/runtime-env.ts';
import { CASES, type Audience, type ContractCase, type ToolCases } from './contract-cases.js';
import { mcpResource, type McpRateLimits } from './config.js';
import { createMcpEndpoint } from './endpoint.js';

const ORIGIN = 'https://canonry.test';
const ISSUER = `${ORIGIN}/api/auth`;
const RESOURCE = mcpResource(ORIGIN);
const CLIENT_ID = 'https://contract.test/client.json';
const CLIENT_NAME = 'Contract Assistant';
const LIMITS: McpRateLimits = {
	windowSeconds: 60,
	callsPerWindow: 10_000,
	proposalsPerWindow: 10_000
};

/** What one call came to, whichever way it was made. */
type Outcome =
	| { kind: 'ok'; payload: unknown }
	| { kind: 'refused'; code: string | null; message: string }
	/** Turned away by the MCP SDK before the adapter ran (difference 3). */
	| { kind: 'rejected'; message: string };

/** A call and what it wrote: the proposals it filed, with what varies between two calls removed. */
interface Observed {
	outcomes: Outcome[];
	written: Record<string, unknown>[][];
}

interface Side {
	call(audience: Audience, tool: string, input: Record<string, unknown>): Promise<Outcome>;
}

/** The GM's side: the real `/mcp` handler. */
interface GmSide extends Side {
	client: Client;
	universes(): Promise<unknown>;
}

/** The table's side: the adapter on its own server, and what its gate saw. */
interface TableSide extends Side {
	client: Client;
	gate: { universes: (string | undefined)[]; ended: McpToolResult[] };
}

let db: Db;
let lockDb: Db;
let auth: Auth;
let world: World;
let universeSlug: string;
let viewerId: string;
let ownerToken: string;
const open: Client[] = [];
const servers: Server[] = [];
const createdUsers: string[] = [];

/** `handler` on a loopback port, so the client's requests are real HTTP and not a function call. */
async function listen(handler: (request: Request) => Promise<Response>): Promise<URL> {
	const server = createServer((req, res) => {
		void (async () => {
			const chunks: Buffer[] = [];
			for await (const chunk of req) chunks.push(chunk as Buffer);
			const method = req.method ?? 'GET';
			const headers = new Headers();
			for (const [name, value] of Object.entries(req.headers)) {
				if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
			}
			const response = await handler(
				new Request(`http://${req.headers.host}${req.url}`, {
					method,
					headers,
					body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks)
				})
			);
			res.writeHead(response.status, Object.fromEntries(response.headers));
			res.end(Buffer.from(await response.arrayBuffer()));
		})().catch((error: unknown) => {
			res.writeHead(500).end(String(error));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	servers.push(server);
	return new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
}

async function connect(url: URL, headers: Record<string, string> = {}): Promise<Client> {
	const client = new Client(
		{ name: 'contract-harness', version: '1.0.0' },
		{ versionNegotiation: { mode: 'auto' } }
	);
	await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
	open.push(client);
	return client;
}

const text = (result: { content?: unknown }): string =>
	Array.isArray(result.content)
		? result.content
				.map((block: { text?: unknown }) => (typeof block?.text === 'string' ? block.text : ''))
				.join('')
		: '';

/** The context the host builds for a caller: what `/mcp` builds for the owner, and what a viewer
 * would get. Shared by the in-process side and the table server, so only the adapter differs. */
function contextFor(role: 'owner' | 'viewer'): ToolContext {
	return {
		db,
		universe: { id: world.universeId, baseUniverseId: null },
		caller: { userId: role === 'owner' ? world.ownerId : viewerId, role },
		locale: negotiateLocale({ accountPreference: null }),
		origin: mcpOrigin(CLIENT_NAME),
		retrieval: null
	};
}

// ---- the two sides ----------------------------------------------------------------------------

function aiSdkSide(): Side {
	const tools = {
		gm: toAiSdkTools(ALL_TOOLS, contextFor('owner')),
		table: toAiSdkTools(ALL_TOOLS, contextFor('viewer'))
	};
	return {
		async call(audience, name, input) {
			const execute = tools[audience][name]!.execute as (
				input: unknown,
				options: unknown
			) => Promise<unknown>;
			try {
				const result = await execute(input, { toolCallId: 'contract', messages: [] });
				return { kind: 'ok', payload: JSON.parse(JSON.stringify(result)) };
			} catch (error) {
				if (error instanceof ToolError) {
					return { kind: 'refused', code: error.code, message: error.message };
				}
				throw error;
			}
		}
	};
}

type McpAnswer = { result: CallToolResult } | { rejected: string };

/** What an MCP client made of one call: the result, or the protocol error the SDK answered with. */
async function callOverMcp(
	client: Client,
	name: string,
	args: Record<string, unknown>
): Promise<McpAnswer> {
	try {
		return { result: await client.callTool({ name, arguments: args }) };
	} catch (error) {
		return { rejected: error instanceof Error ? error.message : String(error) };
	}
}

/** Reads what the client got back into an `Outcome`; `code` is how this side learns a refusal's. */
function outcomeOfMcp(answer: McpAnswer, code: string | null, reached: boolean): Outcome {
	if ('rejected' in answer) return { kind: 'rejected', message: answer.rejected };
	const { result } = answer;
	if (result.isError) {
		// The SDK's own check of an argument answers as an error result too, before the adapter.
		if (!reached) return { kind: 'rejected', message: text(result) };
		return { kind: 'refused', code, message: text(result) };
	}
	// The same answer twice over: the structured content a client validates against the output
	// schema, and the text an older client reads. They must not drift from each other either.
	expect(JSON.parse(text(result))).toEqual(result.structuredContent);
	return { kind: 'ok', payload: JSON.parse(JSON.stringify(result.structuredContent)) };
}

/** The GM's side: the real `/mcp` handler with a real token. The code of a refusal is the one the
 * handler recorded for the call (`mcp_call.error_code`). */
async function realEndpointSide(url: URL): Promise<GmSide> {
	const client = await connect(url, { authorization: `Bearer ${ownerToken}` });
	const recorded = async (tool: string) =>
		db
			.select({ outcome: mcpCall.outcome, errorCode: mcpCall.errorCode })
			.from(mcpCall)
			.where(and(eq(mcpCall.userId, world.ownerId), eq(mcpCall.tool, tool)))
			.orderBy(desc(mcpCall.createdAt));
	return {
		client,
		async call(audience, name, input) {
			if (audience !== 'gm') throw new Error('the real endpoint only reaches the owner');
			const before = (await recorded(name)).length;
			const answer = await callOverMcp(client, name, {
				...input,
				[UNIVERSE_ARGUMENT]: universeSlug
			});
			const after = await recorded(name);
			// Every call leaves a row, one the SDK turned away included, so what says the tool was
			// reached is that the answer is not the SDK's own.
			expect(after.length, `${name} left no usage row`).toBe(before + 1);
			const reached = !(
				'result' in answer && text(answer.result).startsWith('Input validation error')
			);
			const code = after[0]!.errorCode;
			if (after[0]!.outcome === 'error') {
				throw new Error(`${name} failed with an unplanned error: ${JSON.stringify(answer)}`);
			}
			return outcomeOfMcp(answer, code, reached);
		},
		async universes() {
			const answer = await callOverMcp(client, 'list_universes', {});
			if ('rejected' in answer) throw new Error(answer.rejected);
			return answer.result.structuredContent;
		}
	};
}

/** The table's side: the MCP adapter on its own server, with a gate that hands the tools a
 * viewer's context and notes how each call ended. */
async function adapterSide(): Promise<TableSide> {
	const gate = { universes: [] as (string | undefined)[], ended: [] as McpToolResult[] };
	const callGate: McpCallGate = async (_definition, universe) => {
		gate.universes.push(universe);
		return {
			ctx: contextFor('viewer'),
			done: async (result) => {
				gate.ended.push(result);
			}
		};
	};
	const handler = createMcpHandler(() => {
		const server = new McpServer({ name: 'contract-table', version: '1.0.0' });
		registerMcpTools(server, ALL_TOOLS, callGate);
		return server;
	});
	const url = await listen((request) => handler.fetch(request));
	const client = await connect(url);
	return {
		client,
		gate,
		async call(audience, name, input) {
			if (audience !== 'table') throw new Error('the table server only reaches a viewer');
			const reachedBefore = gate.ended.length;
			const answer = await callOverMcp(client, name, {
				...input,
				[UNIVERSE_ARGUMENT]: universeSlug
			});
			const reached = gate.ended.length > reachedBefore;
			const ended = reached ? gate.ended.at(-1) : undefined;
			const code = ended?.kind === 'tool_error' ? ended.code : null;
			return outcomeOfMcp(answer, code, reached);
		}
	};
}

const outputSchemaOf = (tool: string) =>
	ALL_TOOLS.find((definition) => definition.name === tool)!.outputSchema;

// ---- observing what a call wrote ---------------------------------------------------------------

/** Runs `calls` and returns what each ended in and which proposals it filed, then deletes what it
 * filed, so the next adapter starts from the same world and a retry is judged on its own. */
async function observe(
	side: Side,
	audience: Audience,
	tool: string,
	inputs: Record<string, unknown>[]
): Promise<Observed> {
	const outcomes: Outcome[] = [];
	const written: Record<string, unknown>[][] = [];
	const known = new Map<string, string>();
	const label = (id: string) => {
		if (!known.has(id)) known.set(id, `<proposal ${known.size + 1}>`);
		return known.get(id)!;
	};
	const filedIds: string[] = [];
	const planIds: string[] = [];
	for (const input of inputs) {
		const before = new Set(
			(
				await db
					.select({ id: proposal.id })
					.from(proposal)
					.where(eq(proposal.universeId, world.universeId))
			).map((row) => row.id)
		);
		const outcome = await side.call(audience, tool, input);
		// Whatever a side answered satisfies the output schema the tool declared, ids and all.
		if (outcome.kind === 'ok') {
			expect(outputSchemaOf(tool).safeParse(outcome.payload).success, `${tool} output`).toBe(true);
		}
		const filed = (
			await db.select().from(proposal).where(eq(proposal.universeId, world.universeId))
		).filter((row) => !before.has(row.id));
		for (const row of filed) {
			filedIds.push(row.id);
			if (row.planId) planIds.push(row.planId);
		}
		written.push(
			filed.map((row) => {
				const stable: Record<string, unknown> = {};
				for (const [key, value] of Object.entries(row)) {
					if (key === 'id' || key === 'planId' || value instanceof Date) continue;
					stable[key] = value;
				}
				return stable;
			})
		);
		outcomes.push(
			outcome.kind === 'ok' ? { kind: 'ok', payload: stabilise(outcome.payload, label) } : outcome
		);
	}
	if (filedIds.length > 0) await db.delete(proposal).where(inArray(proposal.id, filedIds));
	if (planIds.length > 0) await db.delete(proposalPlan).where(inArray(proposalPlan.id, planIds));
	return { outcomes, written };
}

/** A proposal's id is new on every call; the same one answered to a retry reads the same. */
function stabilise(value: unknown, label: (id: string) => string): unknown {
	if (Array.isArray(value)) return value.map((item) => stabilise(item, label));
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [
				key,
				key === 'proposalId' && typeof item === 'string' ? label(item) : stabilise(item, label)
			])
		);
	}
	return value;
}

// ---- the suite ----------------------------------------------------------------------------------

describe('both adapters over one registry (LOR-1316)', () => {
	let ai: Side;
	let mcpGm: GmSide;
	let mcpTable: TableSide;

	beforeAll(async () => {
		// The `model_config` lock `endpoint.test.ts` takes, for the same reason: another file's
		// backfill sweep acts on every universe in the shared database, and this file's worlds
		// carry entries.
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

		world = await seedWorld(db);
		createdUsers.push(world.ownerId);
		await db
			.update(universe)
			.set({ assistantsAllowed: true })
			.where(eq(universe.id, world.universeId));
		const [row] = await db
			.select({ slug: universe.slug })
			.from(universe)
			.where(eq(universe.id, world.universeId));
		universeSlug = row!.slug;
		viewerId = unique('viewer');
		createdUsers.push(viewerId);
		await db
			.insert(userTable)
			.values({ id: viewerId, name: 'A Player', email: `${viewerId}@canonry.invalid` });
		await db
			.insert(universeMember)
			.values({ universeId: world.universeId, userId: viewerId, role: 'viewer' });

		await replaceMcpGrants(db, {
			userId: world.ownerId,
			clientId: CLIENT_ID,
			universeIds: [world.universeId],
			scopes: ['canon:read', 'canon:propose']
		});
		const now = Math.floor(Date.now() / 1000);
		({ token: ownerToken } = await auth.api.signJWT({
			body: {
				payload: {
					iss: ISSUER,
					aud: RESOURCE,
					sub: world.ownerId,
					azp: CLIENT_ID,
					scope: 'canon:read canon:propose',
					iat: now,
					exp: now + 3000,
					jti: randomUUID()
				}
			}
		}));

		const endpoint = createMcpEndpoint({
			auth,
			db,
			resource: RESOURCE,
			origin: ORIGIN,
			limits: LIMITS,
			retrieval: () => null
		});
		mcpGm = await realEndpointSide(await listen(endpoint));
		mcpTable = await adapterSide();
		ai = aiSdkSide();
	}, 120_000);

	afterAll(async () => {
		await Promise.all(open.splice(0).map((client) => client.close()));
		await Promise.all(
			servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve)))
		);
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

	const mcpFor = (audience: Audience): Side => (audience === 'gm' ? mcpGm : mcpTable);

	describe('the cases cover the registry', () => {
		it('has a set of calls for every tool, and for nothing else', () => {
			expect(Object.keys(CASES).sort()).toEqual(ALL_TOOLS.map((tool) => tool.name).sort());
		});

		it.each(ALL_TOOLS.map((tool) => tool.name))(
			'%s has a success, an invalid input, a refusal (or says why not) and a table audience',
			(name) => {
				const cases: ToolCases | undefined = CASES[name];
				expect(cases, `no calls written for ${name} in contract-cases.ts`).toBeDefined();
				if (!cases) return;
				expect(cases.ok.length).toBeGreaterThan(0);
				expect(cases.invalid.length).toBeGreaterThan(0);
				expect(cases.table.length).toBeGreaterThan(0);
				const refused = Array.isArray(cases.refused) ? cases.refused : [];
				if (!Array.isArray(cases.refused)) expect(cases.refused.none.length).toBeGreaterThan(20);
				else expect(refused.length).toBeGreaterThan(0);
				for (const call of cases.ok) expect([call.audience, call.expect]).toEqual(['gm', 'ok']);
				for (const call of cases.invalid) {
					expect([call.audience, call.expect]).toEqual(['gm', 'invalid_input']);
				}
				for (const call of refused) {
					expect(call.expect).toMatch(/^(not_found|forbidden|invalid_input)$/);
					expect(
						call.field,
						'a refusal the tool decides is not a schema rejection'
					).toBeUndefined();
				}
				for (const call of cases.invalid) expect(call.field).toBeDefined();
				for (const call of cases.table) expect(call.audience).toBe('table');
			}
		);
	});

	describe.each(ALL_TOOLS.map((tool) => tool.name))('%s', (name) => {
		const cases = CASES[name];
		const all: ContractCase[] = cases
			? [
					...cases.ok,
					...cases.invalid,
					...(Array.isArray(cases.refused) ? cases.refused : []),
					...cases.table
				]
			: [];

		it.each(all.map((call) => [`${call.audience}: ${call.label}`, call] as const))(
			'%s',
			async (_label, call) => {
				const input = call.input(world);
				const inputs = call.twice ? [input, input] : [input];
				const viaAi = await observe(ai, call.audience, name, inputs);
				const viaMcp = await observe(mcpFor(call.audience), call.audience, name, inputs);

				// What was declared happened, on the in-process side.
				for (const outcome of viaAi.outcomes) {
					if (call.expect === 'ok') expect(outcome.kind).toBe('ok');
					else expect(outcome).toMatchObject({ kind: 'refused', code: call.expect });
				}

				// What the AI SDK adapter answered, MCP answered.
				viaMcp.outcomes.forEach((mcp, index) => {
					const inProcess = viaAi.outcomes[index]!;
					if (inProcess.kind === 'ok') {
						expect(mcp, 'MCP answered differently from the AI SDK').toEqual(inProcess);
						return;
					}
					expect(inProcess.kind).toBe('refused');
					if (call.field) {
						// Difference 3: the MCP SDK rejected the arguments before the adapter ran.
						expect(inProcess).toMatchObject({ kind: 'refused', code: 'invalid_input' });
						expect(inProcess.kind === 'refused' ? inProcess.message : '').toContain(call.field);
						expect(mcp.kind).toBe('rejected');
						const message = 'message' in mcp ? mcp.message : '';
						expect(message).toContain(`Invalid arguments for tool ${name}`);
						expect(message).toContain(call.field);
						return;
					}
					expect(mcp, 'MCP refused differently from the AI SDK').toEqual(inProcess);
				});

				// The same proposals were written, or none by a read or a refusal.
				expect(viaMcp.written, 'the adapters wrote different proposals').toEqual(viaAi.written);
				if (call.expect !== 'ok') expect(viaAi.written.flat()).toEqual([]);
			}
		);
	});

	describe('what a client is shown', () => {
		/** The JSON schema the model is shown, from the AI SDK's own conversion. */
		const aiView = (definition: AnyToolDefinition) => {
			const tools = toAiSdkTools([definition], contextFor('owner'));
			const tool = tools[definition.name]!;
			return {
				description: tool.description,
				input: asSchema(tool.inputSchema).jsonSchema as Record<string, unknown>,
				output: asSchema(tool.outputSchema!).jsonSchema as Record<string, unknown>,
				metadata: (tool as { metadata?: Record<string, unknown> }).metadata
			};
		};

		/** Difference 7, the JSON Schema dialect: the AI SDK writes draft-07 and the MCP SDK 2020-12,
		 * and the AI SDK closes an input object (`additionalProperties: false`) where the MCP SDK
		 * leaves it open. What the schema says about a field is the same; the keywords that name the
		 * dialect or the closing are dropped from both before they are compared. A tool whose output
		 * is a union has no `type` at its root in the AI SDK's schema, and MCP requires one, so the
		 * MCP SDK adds `type: "object"`: both are given it before they are compared. */
		const dialectFree = (schema: unknown): unknown => {
			if (Array.isArray(schema)) return schema.map(dialectFree);
			if (schema && typeof schema === 'object') {
				return Object.fromEntries(
					Object.entries(schema)
						.filter(
							([key, value]) =>
								key !== '$schema' && !(key === 'additionalProperties' && value === false)
						)
						.map(([key, value]) => [key, dialectFree(value)])
				);
			}
			return schema;
		};

		it('lists the same tools with the same description, title, annotations and output schema', async () => {
			const listed = (await mcpGm.client.listTools()).tools;
			const byName = new Map(listed.map((tool) => [tool.name, tool]));
			for (const definition of ALL_TOOLS) {
				const shown = byName.get(definition.name);
				expect(shown, `${definition.name} is not listed over MCP`).toBeDefined();
				const view = aiView(definition);
				expect(shown!.description).toBe(definition.description);
				expect(shown!.description).toBe(view.description);
				expect(shown!.title).toBe(definition.title);
				expect(shown!.annotations).toMatchObject(definition.annotations);
				const { scope, ...hints } = view.metadata ?? {};
				expect(scope).toBe(definition.scope);
				expect(hints).toEqual(definition.annotations);
				expect(
					dialectFree({ type: 'object', ...shown!.outputSchema }),
					`${definition.name} output schema`
				).toEqual(dialectFree({ type: 'object', ...view.output }));
			}
		});

		it('difference 1: the MCP input is the AI SDK input plus an optional universe', async () => {
			const listed = (await mcpGm.client.listTools()).tools;
			for (const definition of ALL_TOOLS) {
				const shown = listed.find((tool) => tool.name === definition.name)!;
				const { properties, required = [], ...rest } = shown.inputSchema;
				const { [UNIVERSE_ARGUMENT]: extra, ...kept } = properties as Record<string, unknown>;
				expect(extra, `${definition.name} has no universe argument`).toMatchObject({
					type: 'string'
				});
				expect(required).not.toContain(UNIVERSE_ARGUMENT);
				expect(
					dialectFree({ ...rest, properties: kept, ...(required.length > 0 ? { required } : {}) }),
					definition.name
				).toEqual(dialectFree(aiView(definition).input));
			}
		});

		it('difference 2: the real endpoint adds list_universes and nothing else', async () => {
			const names = (await mcpGm.client.listTools()).tools.map((tool) => tool.name).sort();
			expect(names).toEqual([...ALL_TOOLS.map((tool) => tool.name), 'list_universes'].sort());
			expect(await mcpGm.universes()).toEqual({
				universes: [
					{
						slug: universeSlug,
						name: 'Valdoria Reach',
						scopes: ['canon:read', 'canon:propose']
					}
				]
			});
			const table = (await mcpTable.client.listTools()).tools.map((tool) => tool.name).sort();
			expect(table).toEqual(ALL_TOOLS.map((tool) => tool.name).sort());
		});

		it('difference 1: the universe argument reaches the gate and never the tool', async () => {
			const before = mcpTable.gate.universes.length;
			await mcpTable.call('table', 'list_entries', { limit: 1 });
			expect(mcpTable.gate.universes.slice(before)).toEqual([universeSlug]);
		});
	});

	describe('the differences that are allowed', () => {
		it('difference 3: input the SDK rejects is refused over MCP by the SDK, by field', async () => {
			const viaAi = await ai.call('gm', 'list_entries', { limit: 0 });
			const viaMcp = await mcpGm.call('gm', 'list_entries', { limit: 0 });
			expect(viaAi).toEqual({
				kind: 'refused',
				code: 'invalid_input',
				message: 'list_entries: ✖ Too small: expected number to be >=1;   → at limit'
			});
			expect(viaMcp).toEqual({
				kind: 'rejected',
				message:
					'Input validation error: Invalid arguments for tool list_entries: limit: Too small: expected number to be >=1'
			});
		});

		it('difference 4: a failure nobody planned shows an MCP client a fixed sentence', async () => {
			const failing: ToolContext = {
				...contextFor('owner'),
				db: new Proxy(db, {
					get() {
						throw new Error('connection to 10.0.0.7 refused while reading "Aldric Vane"');
					}
				})
			};
			const execute = toAiSdkTools(ALL_TOOLS, failing).list_entries!.execute as (
				input: unknown,
				options: unknown
			) => Promise<unknown>;
			await expect(execute({}, { toolCallId: 'x', messages: [] })).rejects.toThrow(/10\.0\.0\.7/);

			const handler = createMcpHandler(() => {
				const server = new McpServer({ name: 'contract-failing', version: '1.0.0' });
				registerMcpTools(server, ALL_TOOLS, async () => ({
					ctx: failing,
					done: async () => undefined
				}));
				return server;
			});
			const client = await connect(await listen((request) => handler.fetch(request)));
			const answer = await client.callTool({ name: 'list_entries', arguments: {} });
			expect(answer.isError).toBe(true);
			expect(text(answer)).toBe(MCP_INTERNAL_MESSAGE);
		});

		it('difference 5: a proposal carries the origin of the context, on both sides', async () => {
			const input = CASES.propose_entry!.ok[0]!.input(world);
			const viaAi = await observe(ai, 'gm', 'propose_entry', [input]);
			const viaMcp = await observe(mcpGm, 'gm', 'propose_entry', [input]);
			expect(viaAi.written[0]![0]).toMatchObject({ origin: `mcp:${CLIENT_NAME}` });
			expect(viaMcp.written[0]![0]).toMatchObject({ origin: `mcp:${CLIENT_NAME}` });
		});

		it('difference 6: over MCP the code of a refusal is the one the call was recorded with', async () => {
			const viaMcp = await mcpGm.call('gm', 'get_entry', { entry: 'no-such-entry' });
			expect(viaMcp).toMatchObject({ kind: 'refused', code: 'not_found' });
		});
	});
});
