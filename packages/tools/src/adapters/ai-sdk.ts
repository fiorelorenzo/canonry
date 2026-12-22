/**
 * The in-product Loremaster's view of the registry: tool definitions become AI SDK v7 `tool()`
 * objects bound to one context. This is the only file in the package that may import the AI
 * SDK, and `boundary.test.ts` holds it to that.
 */
import { tool, type Tool } from 'ai';
import type { ToolContext } from '../context.js';
import { invokeTool, type AnyToolDefinition } from '../tool.js';

/**
 * `{ [name]: tool }`, ready for `streamText({ tools })`. Each tool's `execute` is `invokeTool`:
 * the input is parsed again by the tool's own schema, the result is parsed by its output schema,
 * and a refusal (`forbidden`, `not_found`) is thrown as a `ToolError` whose message is written for
 * a model, which the AI SDK hands back as a tool error the model can read.
 *
 * `ctx` is bound once per call of `toAiSdkTools`, so build the tools per request: the caller and
 * the universe are part of what a tool is allowed to see.
 */
export function toAiSdkTools<TContext = ToolContext>(
	definitions: readonly AnyToolDefinition<TContext>[],
	ctx: TContext
): Record<string, Tool> {
	const tools: Record<string, Tool> = {};
	for (const definition of definitions) {
		if (definition.name in tools) throw new Error(`two tools are named "${definition.name}"`);
		tools[definition.name] = tool({
			description: definition.description,
			inputSchema: definition.inputSchema,
			outputSchema: definition.outputSchema,
			// Not sent to the model; carried onto the tool call so the chat can tell a read from a write.
			metadata: { scope: definition.scope, ...definition.annotations },
			execute: (input) => invokeTool(definition, ctx, input)
		});
	}
	return tools;
}
