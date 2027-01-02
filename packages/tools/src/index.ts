// Public surface of @canonry/tools (LOR-1311, design "One tool layer for the Loremaster and for
// MCP"). Transport-free: the AI SDK adapter is the separate entry `@canonry/tools/ai-sdk`.

export {
	IMPORT_SCOPE,
	ToolError,
	defineTool,
	invokeTool,
	type AnyToolDefinition,
	type McpToolDefinition,
	type ToolAnnotations,
	type ToolDefinition,
	type ToolErrorCode,
	type Refusal,
	type ToolScope
} from './tool.js';
export {
	audienceOf,
	type Audience,
	type Caller,
	type ToolContext,
	type ToolOrigin,
	type ToolRequest,
	type ToolRetrieval,
	type ToolSource,
	type ToolUniverse
} from './context.js';
export { ALL_TOOLS, IMPORT_TOOLS, PROPOSE_TOOLS, READ_TOOLS, toolsForScopes } from './registry.js';
export {
	IMPORT_TOOL_NAMES,
	createImportToolDefinitions,
	type ImportEntityKind,
	type ImportPredicate,
	type ImportToolHost,
	type ImportToolInput,
	type ImportToolName,
	type ImportToolOutput
} from './tools/import.js';
export {
	entityClaims,
	getEntry,
	listEntries,
	neighbours,
	openFlags,
	pendingProposals,
	playersKnow,
	recentChanges,
	thinEntries,
	unwrittenNames,
	waitingDecisions,
	proposeClaim,
	proposeEdit,
	proposeEntry,
	searchCanon,
	worldAtSession
} from './tools/index.js';
export type { ClaimView, EntryRef, Evidence, Predicate } from './schemas.js';
export {
	EvidenceInputSchema,
	REQUEST_SOURCE,
	type EvidenceInput,
	type StoredEvidence
} from './evidence.js';
export { corpusHits, lexicalSearch, type LexicalHit } from './search/retrieval.js';
export {
	sourcesFromHits,
	type BlankEntry,
	type EntrySource,
	type PageSource
} from './search/sources.js';
export { lexicalRulesSearch, type RulesSource } from './search/rules.js';
export { findEntry, findEntryNamed } from './queries/entries.js';
