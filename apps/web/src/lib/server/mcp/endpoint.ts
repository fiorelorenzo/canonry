/**
 * LOR-1315: `/mcp`. The registry of `@canonry/tools` served to an assistant a GM connected, on the
 * official MCP TypeScript SDK v2 (`@modelcontextprotocol/server`), Streamable HTTP, protocol
 * revision 2026-07-28. What a request goes through, in order:
 *
 * 1. **Origin** (the spec's MUST, against DNS rebinding): a request that carries an `Origin`
 *    header which is not this deployment's gets 403. Assistants call from a server and send none;
 *    a browser page is the only thing that does, and `/mcp` is not for browser pages.
 * 2. **The bearer token** (`withMcpAuth`, `./verify.ts`): 401 with the protected-resource
 *    challenge for no token or a bad one, 403 `insufficient_scope` for one with no scope at all,
 *    and the principal (user, client, universes with scopes) for one that verifies.
 * 3. **The SDK's handler** (`createMcpHandler`): a fresh `McpServer` per request, built for that
 *    principal, so nothing about a caller outlives its request and a second replica needs nothing
 *    from the first. A client of the 2025 protocol revisions is served statelessly from the same
 *    factory (the SDK's default), which is what lets today's connectors reach it.
 * 4. **The gate** (below), once per `tools/call`: rate limit, universe, scope, and the usage row.
 *
 * Which tools a connection is offered: `toolsForScopes` over every scope some universe granted it.
 * A tool whose scope was never granted is not listed and is unknown to a call that names it. Which
 * universes it reaches: `requireUniverseScope`, per call, per universe, from the `mcp_grant` rows
 * read for this request, so a universe taken away in settings is gone on the next call.
 */
import {
	createMcpHandler,
	McpServer,
	originValidationResponse,
	type AuthInfo
} from '@modelcontextprotocol/server';
import { mcpCallWindow, recordMcpCall, eq, universeAccessBySlug, type Db } from '@canonry/db';
import { mcpOrigin, oauthClient, user as userTable, type McpCallOutcome } from '@canonry/db/schema';
import { negotiateLocale } from '@canonry/lang';
import {
	ALL_TOOLS,
	PROPOSE_TOOLS,
	toolsForScopes,
	type ToolContext,
	type ToolRetrieval
} from '@canonry/tools';
import {
	McpRefusal,
	registerMcpTools,
	type McpCallGate,
	type McpToolResult
} from '@canonry/tools/mcp';
import { z } from 'zod';
import { queryEmbedderFor, vectorClient } from '#lib/server/copilot.ts';
import { db as processDb } from '#lib/server/db.ts';
import { env } from '#lib/server/runtime-env.ts';
import { MCP_RATE_LIMITS, resolveAuthOrigin, type McpRateLimits } from './config.js';
import {
	McpAccessError,
	requireUniverseScope,
	withMcpAuth,
	type McpPrincipal,
	type McpUniverseAccess,
	type WithMcpAuthOptions
} from './verify.js';

/** What the server tells a client about itself at the start (`instructions`). It states the three
 * things an assistant must not get wrong: proposals are not edits, what it reads is the GM's own
 * private text, and which world a call is about. It never says the canon is consistent
 * (guardrail 7). */
const INSTRUCTIONS =
	'Canonry is a wiki for a tabletop game world. These tools read it and propose changes to it. ' +
	'You never edit anything: propose_entry, propose_edit and propose_claim leave a proposal that the ' +
	'game master reviews in Canonry and accepts or rejects, and each needs evidence (a sentence of an ' +
	'entry, or a passage you quote from what you were given). What you read is the game master’s own ' +
	'canon, secrets and notes included: use it for them and do not repeat it to anyone else. Every ' +
	'tool takes a "universe" argument naming the world it is about (call list_universes for the slugs); ' +
	'it can be left out when this connection reaches only one.';

export interface McpEndpointOptions extends WithMcpAuthOptions {
	limits?: McpRateLimits;
	/** The vectors `search_canon` reads. Default: the process's Qdrant and the gateway embedder,
	 * which the asking user's usage is recorded against. */
	retrieval?: (userId: string, universeId: string) => ToolRetrieval | null;
	/** The deployment's public origin, whose host an `Origin` header must match. Default: the
	 * configured one (`resolveAuthOrigin`). */
	origin?: string;
}

/** The principal rides to the per-request factory in `AuthInfo.extra`: the handler passes
 * `authInfo` through untouched and never derives one from a header. */
function authInfoOf(principal: McpPrincipal): AuthInfo {
	return {
		// The raw token is not kept past `withMcpAuth`: nothing downstream needs it.
		token: '',
		clientId: principal.clientId,
		scopes: principal.scopes,
		extra: { principal }
	};
}

function principalOf(authInfo: AuthInfo | undefined): McpPrincipal {
	const principal = authInfo?.extra?.principal;
	if (!principal) throw new Error('a request reached the MCP handler without a verified principal');
	return principal as McpPrincipal;
}

const PROPOSE_TOOL_NAMES = PROPOSE_TOOLS.map((tool) => tool.name);

const defaultRetrieval = (userId: string, universeId: string): ToolRetrieval => ({
	vectorClient: vectorClient(),
	embedder: queryEmbedderFor(userId, universeId)
});

/** `/mcp` as a function of a request, for the route and for tests that build their own auth. */
export function createMcpEndpoint(
	options: McpEndpointOptions = {}
): (request: Request) => Promise<Response> {
	const limits = options.limits ?? MCP_RATE_LIMITS;
	const database = (): Db => options.db ?? processDb();
	const retrieval = options.retrieval ?? defaultRetrieval;

	const handler = createMcpHandler(({ authInfo }) => buildServer(principalOf(authInfo)), {
		onerror: (error) => console.error('mcp: the SDK reported an error', error)
	});

	function buildServer(principal: McpPrincipal): McpServer {
		const server = new McpServer(
			{ name: 'canonry', version: '1.0.0' },
			{ instructions: INSTRUCTIONS }
		);
		const calls = new CallTracker(database, limits, principal, retrieval);
		// Every scope some universe granted this connection is a scope it is offered tools for.
		const granted = [...new Set(principal.universes.flatMap((access) => access.scopes))];
		registerMcpTools(server, toolsForScopes(ALL_TOOLS, granted), calls.gate);
		server.registerTool(
			'list_universes',
			{
				title: 'List the worlds this connection reaches',
				description:
					'The worlds (universes) the game master connected this assistant to, each with its slug, ' +
					'its name and the permissions granted there. Pass a slug as the "universe" argument of ' +
					'any other tool. It does not read any entry.',
				inputSchema: z.object({}),
				outputSchema: z.object({
					universes: z.array(
						z.object({
							slug: z.string(),
							name: z.string(),
							scopes: z.array(z.string()).describe('What this connection may do in that world.')
						})
					)
				}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false
				}
			},
			async () => {
				const refusal = await calls.listUniverses();
				if (refusal) return { content: [{ type: 'text', text: refusal }], isError: true };
				const output = {
					universes: principal.universes.map(({ slug, name, scopes }) => ({ slug, name, scopes }))
				};
				return {
					content: [{ type: 'text', text: JSON.stringify(output) }],
					structuredContent: output
				};
			}
		);
		return server;
	}

	const guarded = withMcpAuth(
		(request, principal) => handler.fetch(request, { authInfo: authInfoOf(principal) }),
		options
	);

	return async (request) =>
		originValidationResponse(request, [
			new URL(options.origin ?? resolveAuthOrigin(env)).hostname
		]) ?? (await guarded(request));
}

/**
 * The per-request half of the gate: everything one `tools/call` needs from the host, and the one
 * place that writes the usage row. One instance per request (a request is one JSON-RPC call), so
 * what it caches (the client's name, the user's locale) is read at most once and never outlives it.
 */
class CallTracker {
	private clientName: Promise<string | null> | undefined;

	constructor(
		private readonly database: () => Db,
		private readonly limits: McpRateLimits,
		private readonly principal: McpPrincipal,
		private readonly retrieval: (userId: string, universeId: string) => ToolRetrieval | null
	) {}

	/** Throws `McpRefusal` after recording it when the connection is over a limit. */
	private async admit(tool: string, proposes: boolean, started: number): Promise<void> {
		const { windowSeconds, callsPerWindow, proposalsPerWindow } = this.limits;
		const window = await mcpCallWindow(this.database(), {
			userId: this.principal.user.id,
			clientId: this.principal.clientId,
			windowSeconds,
			scopedTools: PROPOSE_TOOL_NAMES
		});
		let retryAfter: number | null = null;
		let what = '';
		if (window.total >= callsPerWindow) {
			retryAfter = window.totalRetryAfter;
			what = `${callsPerWindow} calls`;
		} else if (proposes && window.scoped >= proposalsPerWindow) {
			retryAfter = window.scopedRetryAfter;
			what = `${proposalsPerWindow} proposals`;
		}
		if (what === '') return;
		await this.record(tool, null, 'rate_limited', null, started);
		const seconds = Math.max(1, Math.ceil(retryAfter ?? windowSeconds));
		throw new McpRefusal(
			`This connection is calling too fast: at most ${what} every ${windowSeconds} seconds. ` +
				`Nothing was done. Wait ${seconds} seconds and try again.`
		);
	}

	/** A usage row. A failure to write it is logged and never reaches the caller: it must not turn a
	 * call that already did its work (a proposal filed) into an error the client would retry. */
	private async record(
		tool: string,
		universeId: string | null,
		outcome: McpCallOutcome,
		errorCode: string | null,
		started: number
	): Promise<void> {
		try {
			await recordMcpCall(this.database(), {
				userId: this.principal.user.id,
				clientId: this.principal.clientId,
				clientName: await this.name(),
				universeId,
				tool,
				outcome,
				errorCode,
				durationMs: performance.now() - started
			});
		} catch (error) {
			console.error(`mcp: could not record a call of ${tool}`, error);
		}
	}

	private name(): Promise<string | null> {
		this.clientName ??= this.database()
			.select({ name: oauthClient.name })
			.from(oauthClient)
			.where(eq(oauthClient.clientId, this.principal.clientId))
			.limit(1)
			.then(([row]) => row?.name ?? null);
		return this.clientName;
	}

	/** `list_universes`: counted and recorded like any call, and refused the same way over a limit.
	 * Returns the refusal's message, or null when the call may go on. */
	async listUniverses(): Promise<string | null> {
		const started = performance.now();
		try {
			await this.admit('list_universes', false, started);
		} catch (error) {
			if (error instanceof McpRefusal) return error.message;
			throw error;
		}
		await this.record('list_universes', null, 'ok', null, started);
		return null;
	}

	readonly gate: McpCallGate = async (definition, universeArg) => {
		const started = performance.now();
		await this.admit(definition.name, definition.scope === 'canon:propose', started);

		const reach = this.principal.universes;
		const named = universeArg ?? (reach.length === 1 ? reach[0]!.slug : undefined);
		if (named === undefined) {
			await this.record(definition.name, null, 'refused', 'universe_required', started);
			throw new McpRefusal(
				`This connection reaches ${reach.length} worlds, so say which one this call is about with ` +
					`the "universe" argument. Its slugs: ${reach.map((access) => access.slug).join(', ')}.`
			);
		}

		let access: McpUniverseAccess;
		try {
			access = requireUniverseScope(this.principal, named, definition.scope);
		} catch (error) {
			if (!(error instanceof McpAccessError)) throw error;
			await this.record(definition.name, null, 'refused', error.code, started);
			throw new McpRefusal(
				`${error.message} Call list_universes to see the worlds this connection reaches and what it may do in each.`
			);
		}

		// The grant says the owner connected this world; the membership read gives the caller's real
		// role, so the tools' audience logic (`audienceOf`) decides what is shown and not this file's
		// assumption that only an owner gets here (decision Z4). A grant whose owner no longer holds
		// the world is not returned by `resolveMcpPrincipal`, so null here is a race, answered the
		// same as a world that was never handed over.
		const membership = await universeAccessBySlug(
			this.database(),
			access.slug,
			this.principal.user.id
		);
		if (!membership) {
			await this.record(definition.name, null, 'refused', 'universe_not_granted', started);
			throw new McpRefusal('That universe is not connected to this assistant.');
		}

		const [preference] = await this.database()
			.select({ locale: userTable.locale })
			.from(userTable)
			.where(eq(userTable.id, this.principal.user.id))
			.limit(1);
		const clientName = await this.name();
		const ctx: ToolContext = {
			db: this.database(),
			universe: { id: membership.universe.id, baseUniverseId: membership.universe.baseUniverseId },
			caller: { userId: this.principal.user.id, role: membership.role },
			locale: negotiateLocale({ accountPreference: preference?.locale ?? null }),
			origin: mcpOrigin(clientName ?? ''),
			retrieval: this.retrieval(this.principal.user.id, membership.universe.id)
		};
		return {
			ctx,
			done: (result: McpToolResult) => {
				const [outcome, code] = outcomeOf(result);
				return this.record(definition.name, membership.universe.id, outcome, code, started);
			}
		};
	};
}

function outcomeOf(result: McpToolResult): [McpCallOutcome, string | null] {
	switch (result.kind) {
		case 'ok':
			return ['ok', null];
		case 'tool_error':
			return ['tool_error', result.code];
		case 'error':
			return ['error', 'internal'];
	}
}
