/**
 * The MCP view of the registry (LOR-1315): tool definitions become tools of a
 * `@modelcontextprotocol/server` v2 `McpServer`, one server per HTTP request (the SDK's
 * `createMcpHandler` builds a fresh one for each, and the 2026-07-28 protocol has no session to
 * keep). With `./ai-sdk.ts` this is the only file in the package that may import a transport, and
 * `boundary.test.ts` holds it to that.
 *
 * The adapter knows nothing about who is calling or how they were authenticated. It owns what is
 * MCP's alone: how a tool is described to a client, how a result and a refusal are shaped, and how
 * a client names the universe a call is about. Everything that is the host's (the token, the
 * grants, the rate limit, the usage record) arrives as one function, the `McpCallGate`.
 *
 * **How a client names the universe: an argument on every tool call.** MCP 2026-07-28 is
 * stateless (no session header, no `initialize` that keeps state), so "choose a universe once for
 * the connection" has nowhere to live without inventing a session of our own. A call therefore
 * carries `universe`, the world's slug (`list_universes`, which the host adds, says which a
 * connection reaches). The tools' own schemas do not change and know nothing of it: the adapter
 * extends each one's input with the argument, takes it out again and hands the tool the rest.
 * When the connection reaches exactly one universe the argument is optional and defaults to it.
 */
import { isMcpScope } from '@canonry/db';
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ToolContext } from '../context.js';
import {
	invokeTool,
	ToolError,
	type AnyToolDefinition,
	type McpToolDefinition,
	type ToolErrorCode
} from '../tool.js';

/** The name of the argument every tool call carries to say which universe it is about. */
export const UNIVERSE_ARGUMENT = 'universe';

/** How a call that reached a tool ended. A refusal before a tool was reached never gets here: the
 * gate throws `McpRefusal` and has recorded it itself. */
export type McpToolResult =
	{ kind: 'ok' } | { kind: 'tool_error'; code: ToolErrorCode } | { kind: 'error' };

/** A call the gate let through: the context to run the tool in, and how to say it ended. */
export interface McpCall {
	ctx: ToolContext;
	/** Called exactly once, after the tool returned or threw. A failure here is the host's to
	 * handle (it must not turn a finished call into an error), so the adapter does not catch it. */
	done(result: McpToolResult): Promise<void>;
}

/**
 * The host's decision about one call, made before the tool is looked at: is this connection
 * within its limits, is `universe` (undefined when the client named none) one it reaches with the
 * scope this tool needs, and in which context should the tool run? Throws `McpRefusal` to turn
 * the call away with a message a model can act on. The host records every call it sees, refused
 * ones included.
 */
export type McpCallGate = (
	definition: McpToolDefinition,
	universe: string | undefined
) => Promise<McpCall>;

/** A refusal the host chose to word for the model: shown to it as the tool's error. */
export class McpRefusal extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'McpRefusal';
	}
}

/** The schema a client sees for `definition`: its own input with `universe` added. */
export function mcpInputSchema(definition: AnyToolDefinition): z.ZodObject {
	const schema = definition.inputSchema;
	if (!(schema instanceof z.ZodObject)) {
		throw new Error(`tool "${definition.name}" has an input schema that is not an object`);
	}
	if (UNIVERSE_ARGUMENT in schema.shape) {
		throw new Error(
			`tool "${definition.name}" already has an argument named "${UNIVERSE_ARGUMENT}"`
		);
	}
	return schema.extend({
		[UNIVERSE_ARGUMENT]: z
			.string()
			.min(1)
			.optional()
			.describe(
				'The slug of the world this call is about, as list_universes gives it. Optional when this ' +
					'connection reaches exactly one world; required when it reaches several.'
			)
	});
}

function textResult(value: unknown): { type: 'text'; text: string }[] {
	return [{ type: 'text', text: JSON.stringify(value) }];
}

function failure(message: string): CallToolResult {
	return { content: [{ type: 'text', text: message }], isError: true };
}

/** What a model is told when a tool failed in a way that is Canonry's, not its own to fix. The
 * detail is in the server log; a message built from a thrown error could carry canon text. */
export const MCP_INTERNAL_MESSAGE = 'Canonry could not complete this call. Try again later.';

/** Registers `definitions` on `server`, each behind `gate`. A definition under a scope no grant
 * can carry (the import loop's) is refused, however it got here. */
export function registerMcpTools(
	server: McpServer,
	definitions: readonly McpToolDefinition[],
	gate: McpCallGate
): void {
	for (const definition of definitions) {
		if (!isMcpScope(definition.scope)) {
			throw new Error(`tool "${definition.name}" is not one an assistant can be offered`);
		}
		server.registerTool(
			definition.name,
			{
				title: definition.title,
				description: definition.description,
				inputSchema: mcpInputSchema(definition),
				outputSchema: definition.outputSchema,
				annotations: definition.annotations
			},
			async (args: Record<string, unknown>): Promise<CallToolResult> => {
				const { [UNIVERSE_ARGUMENT]: universe, ...input } = args;
				let call: McpCall;
				try {
					call = await gate(definition, typeof universe === 'string' ? universe : undefined);
				} catch (error) {
					if (error instanceof McpRefusal) return failure(error.message);
					console.error(`mcp: the gate failed for ${definition.name}`, error);
					return failure(MCP_INTERNAL_MESSAGE);
				}

				let result: CallToolResult;
				let outcome: McpToolResult;
				try {
					const output = (await invokeTool(definition, call.ctx, input)) as Record<string, unknown>;
					result = { content: textResult(output), structuredContent: output };
					outcome = { kind: 'ok' };
				} catch (error) {
					if (error instanceof ToolError && error.code !== 'internal') {
						result = failure(error.message);
						outcome = { kind: 'tool_error', code: error.code };
					} else {
						console.error(`mcp: ${definition.name} failed`, error);
						result = failure(MCP_INTERNAL_MESSAGE);
						outcome = { kind: 'error' };
					}
				}
				await call.done(outcome);
				return result;
			}
		);
	}
}
