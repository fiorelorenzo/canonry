/**
 * LOR-1311, design "One tool layer for the Loremaster and for MCP": a tool is defined once, here,
 * and served by an adapter (`./adapters/ai-sdk.ts` for the in-product Loremaster; the MCP adapter
 * of LOR-1315 will be the second). Nothing in this file or in a tool imports the AI SDK or the MCP
 * SDK, and `boundary.test.ts` fails when one does: a tool is a transport-free function of a
 * context and a validated input, the same seam `@canonry/import`'s driver interface keeps (SPEC.md
 * §11.2).
 */
import type { McpScope } from '@canonry/db';
import { z } from 'zod';
import type { ToolContext } from './context.js';

/** The scopes a tool may need: LOR-1246's, in `@canonry/db`'s `MCP_SCOPES`. The import tools
 * (LOR-1244) add `import:job` when they arrive; no read tool needs it. */
export type ToolScope = McpScope;

/**
 * The four hints MCP defines for a tool (`ToolAnnotations` in the MCP specification), all
 * required so that no tool relies on a transport's default: MCP's own defaults are
 * `destructiveHint: true` and `openWorldHint: true`, which is the opposite of what a read tool
 * wants to say, and a caller that forgets a field would silently publish the pessimistic one.
 *
 * - `readOnlyHint`: the tool does not write.
 * - `destructiveHint`: it may delete or overwrite (meaningful only when not read-only).
 * - `idempotentHint`: calling it again with the same input changes nothing more (meaningful only
 *   when not read-only).
 * - `openWorldHint`: it reaches outside Canonry's own data.
 */
export interface ToolAnnotations {
	readOnlyHint: boolean;
	destructiveHint: boolean;
	idempotentHint: boolean;
	openWorldHint: boolean;
}

export interface ToolDefinition<
	TInput extends z.ZodType = z.ZodType,
	TOutput extends z.ZodType = z.ZodType
> {
	/** The name a model calls it by: lower snake case, unique in a registry. */
	name: string;
	/** A short human title, English, for a client that lists tools. */
	title: string;
	/** Written for a model, in English: what it returns, what it does not, how it differs from
	 * its neighbours. Guardrail 7: never a word that promises the canon is consistent. */
	description: string;
	inputSchema: TInput;
	outputSchema: TOutput;
	annotations: ToolAnnotations;
	/** The scope a caller has to hold to be offered this tool. */
	scope: ToolScope;
	/** Receives an input already parsed by `inputSchema` (defaults applied). A method, not a
	 * property, so a `ToolDefinition<A, B>` is assignable to `AnyToolDefinition`. */
	run(ctx: ToolContext, input: z.output<TInput>): Promise<z.output<TOutput>>;
}

export type AnyToolDefinition = ToolDefinition<z.ZodType, z.ZodType>;

const TOOL_NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;

/** Identity function that checks a definition's own consistency at module load, so a tool that
 * says it is read-only and destructive at once cannot be registered. */
export function defineTool<TInput extends z.ZodType, TOutput extends z.ZodType>(
	definition: ToolDefinition<TInput, TOutput>
): ToolDefinition<TInput, TOutput> {
	if (!TOOL_NAME.test(definition.name)) {
		throw new Error(`tool name "${definition.name}" is not lower snake case`);
	}
	if (definition.annotations.readOnlyHint && definition.annotations.destructiveHint) {
		throw new Error(`tool "${definition.name}" cannot be both read-only and destructive`);
	}
	return definition;
}

/** Why a tool refused or could not answer. `forbidden` and `not_found` are the two a caller's
 * role and universe produce; a tool never tells a caller which of the two it was for something
 * the caller may not know exists (see `./context.ts`, "GM-only"). */
export type ToolErrorCode = 'invalid_input' | 'not_found' | 'forbidden' | 'internal';

export class ToolError extends Error {
	constructor(
		readonly code: ToolErrorCode,
		message: string
	) {
		super(message);
		this.name = 'ToolError';
	}
}

/**
 * Runs a tool the way every adapter does: parse the input, run, parse the output. Parsing the
 * output is the contract: a tool whose result does not satisfy its own `outputSchema` fails here,
 * loudly, in a test, rather than reaching a model or an MCP client in a shape it was never told
 * about; and it strips any field the schema does not name, so nothing leaves a tool by accident.
 */
export async function invokeTool<TInput extends z.ZodType, TOutput extends z.ZodType>(
	definition: ToolDefinition<TInput, TOutput>,
	ctx: ToolContext,
	rawInput: unknown
): Promise<z.output<TOutput>> {
	const input = definition.inputSchema.safeParse(rawInput);
	if (!input.success) {
		throw new ToolError(
			'invalid_input',
			`${definition.name}: ${z.prettifyError(input.error).replaceAll('\n', '; ')}`
		);
	}
	const result = await definition.run(ctx, input.data);
	const output = definition.outputSchema.safeParse(result);
	if (!output.success) {
		throw new ToolError(
			'internal',
			`${definition.name} returned a result that does not match its output schema: ${z.prettifyError(output.error).replaceAll('\n', '; ')}`
		);
	}
	return output.data;
}
