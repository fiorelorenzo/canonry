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
import { admitMcpCall, eq, finishMcpCall, universeAccessBySlug, type Db } from '@canonry/db';
import { mcpOrigin, oauthClient, user as userTable, type McpCallOutcome } from '@canonry/db/schema';
import { negotiateLocale } from '@canonry/lang';
import {
	ALL_TOOLS,
	PROPOSE_TOOLS,
	type AnyToolDefinition,
	toolsForScopes,
	type ToolContext,
	type ToolRetrieval
} from '@canonry/tools';
import {
	MCP_INTERNAL_MESSAGE,
	McpRefusal,
	registerMcpTools,
	type McpCall,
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
				const output = {
					universes: principal.universes.map(({ slug, name, scopes }) => ({ slug, name, scopes }))
				};
				const answered = await calls.listUniverses();
				if (answered !== null)
					return { content: [{ type: 'text', text: answered }], isError: true };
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
 * what it caches (the client's name) is read at most once and never outlives it.
 *
 * A call is admitted before anything else (`admitMcpCall`: the rate limit and the `in_flight` row,
 * in one atomic step) and finished exactly once on every path after it, a refusal and a failure
 * included, so a row never stays `in_flight` unless the process died.
 */
class CallTracker {
	private clientName: Promise<string | null> | undefined;

	constructor(
		private readonly database: () => Db,
		private readonly limits: McpRateLimits,
		private readonly principal: McpPrincipal,
		private readonly retrieval: (userId: string, universeId: string) => ToolRetrieval | null
	) {}

	/** Throws `McpRefusal` when the connection is over a limit, and returns the admitted call's row
	 * otherwise. A call turned away is logged and not recorded: a flood the limit refuses must not
	 * grow the table the limit scans. */
	private async admit(tool: string): Promise<string> {
		const { windowSeconds, callsPerWindow, proposalsPerWindow } = this.limits;
		const admission = await admitMcpCall(this.database(), {
			userId: this.principal.user.id,
			clientId: this.principal.clientId,
			clientName: await this.name(),
			tool,
			limits: {
				windowSeconds,
				callsPerWindow,
				scopedPerWindow: proposalsPerWindow,
				scopedTools: PROPOSE_TOOL_NAMES
			}
		});
		if (admission.admitted) return admission.id;
		console.warn(
			`mcp: rate limited user=${this.principal.user.id} client=${this.principal.clientId} ` +
				`tool=${tool} limit=${admission.limit}`
		);
		const what =
			admission.limit === 'calls' ? `${callsPerWindow} calls` : `${proposalsPerWindow} proposals`;
		throw new McpRefusal(
			`This connection is calling too fast: at most ${what} every ${windowSeconds} seconds. ` +
				`Nothing was done. Wait ${admission.retryAfterSeconds} seconds and try again.`
		);
	}

	/** Ends an admitted call. A failure to write is logged and never reaches the caller: it must not
	 * turn a call that already did its work (a proposal filed) into an error the client would
	 * retry. */
	private async finish(
		id: string,
		started: number,
		universeId: string | null,
		outcome: Exclude<McpCallOutcome, 'in_flight'>,
		errorCode: string | null
	): Promise<void> {
		try {
			await finishMcpCall(this.database(), id, {
				universeId,
				outcome,
				errorCode,
				durationMs: performance.now() - started
			});
		} catch (error) {
			console.error('mcp: could not finish the record of a call', error);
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
	 * Returns the text of an error to show the model, or null when the call may go on. Nothing but
	 * a refusal's own words reaches the model: any other failure (a driver error can carry a
	 * connection string) is logged and answered with the adapter's fixed sentence. */
	async listUniverses(): Promise<string | null> {
		const started = performance.now();
		let id: string;
		try {
			id = await this.admit('list_universes');
		} catch (error) {
			if (error instanceof McpRefusal) return error.message;
			console.error('mcp: admitting list_universes failed', error);
			return MCP_INTERNAL_MESSAGE;
		}
		await this.finish(id, started, null, 'ok', null);
		return null;
	}

	readonly gate: McpCallGate = async (definition, universeArg) => {
		const started = performance.now();
		const id = await this.admit(definition.name);
		try {
			return await this.open(definition, universeArg, id, started);
		} catch (error) {
			// A refusal was finished where it was decided; anything else is a failure of ours.
			if (!(error instanceof McpRefusal)) await this.finish(id, started, null, 'error', 'internal');
			throw error;
		}
	};

	private async open(
		definition: AnyToolDefinition,
		universeArg: string | undefined,
		id: string,
		started: number
	): Promise<McpCall> {
		const reach = this.principal.universes;
		const named = universeArg ?? (reach.length === 1 ? reach[0]!.slug : undefined);
		if (named === undefined) {
			await this.finish(id, started, null, 'refused', 'universe_required');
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
			await this.finish(id, started, null, 'refused', error.code);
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
			await this.finish(id, started, null, 'refused', 'universe_not_granted');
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
				return this.finish(id, started, membership.universe.id, outcome, code);
			}
		};
	}
}

function outcomeOf(result: McpToolResult): [Exclude<McpCallOutcome, 'in_flight'>, string | null] {
	switch (result.kind) {
		case 'ok':
			return ['ok', null];
		case 'tool_error':
			return ['tool_error', result.code];
		case 'error':
			return ['error', 'internal'];
	}
}
