// Public surface of @canonry/tools (LOR-1311, design "One tool layer for the Loremaster and for
// MCP"). Transport-free: the AI SDK adapter is the separate entry `@canonry/tools/ai-sdk`.

export {
	ToolError,
	defineTool,
	invokeTool,
	type AnyToolDefinition,
	type ToolAnnotations,
	type ToolDefinition,
	type ToolErrorCode,
	type ToolScope
} from './tool.js';
export {
	audienceOf,
	type Audience,
	type Caller,
	type ToolContext,
	type ToolOrigin,
	type ToolRetrieval,
	type ToolUniverse
} from './context.js';
export { ALL_TOOLS, READ_TOOLS, toolsForScopes } from './registry.js';
export {
	entityClaims,
	getEntry,
	listEntries,
	neighbours,
	openFlags,
	pendingProposals,
	searchCanon,
	worldAtSession
} from './tools/index.js';
export type { ClaimView, EntryRef, Evidence, Predicate } from './schemas.js';
