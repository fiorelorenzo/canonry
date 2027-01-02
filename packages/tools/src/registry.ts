import { entityClaims } from './tools/entity-claims.js';
import { getEntry } from './tools/get-entry.js';
import { listEntries } from './tools/list-entries.js';
import { neighbours } from './tools/neighbours.js';
import { openFlags } from './tools/open-flags.js';
import { pendingProposals } from './tools/pending-proposals.js';
import { proposeClaim } from './tools/propose-claim.js';
import { proposeEdit } from './tools/propose-edit.js';
import { proposeEntry } from './tools/propose-entry.js';
import { searchCanon } from './tools/search-canon.js';
import { worldAtSession } from './tools/world-at-session.js';
import {
	playersKnow,
	recentChanges,
	thinEntries,
	unwrittenNames,
	waitingDecisions
} from './tools/world-state.js';
import { createImportToolDefinitions } from './tools/import.js';
import type { McpToolDefinition, ToolScope } from './tool.js';

/** The read tools, all under `canon:read`. They never write: `registry.test.ts` holds each to
 * `readOnlyHint` and runs them against a database that refuses writes. */
export const READ_TOOLS: readonly McpToolDefinition[] = [
	searchCanon,
	getEntry,
	listEntries,
	entityClaims,
	neighbours,
	worldAtSession,
	openFlags,
	pendingProposals,
	waitingDecisions,
	unwrittenNames,
	recentChanges,
	playersKnow,
	thinEntries
];

/** The propose tools, all under `canon:propose` (LOR-1313). Each files a proposal and writes
 * nothing else, requires evidence it checks against the world, and records the call's origin on
 * what it files; `propose-tools.test.ts` holds them to that. */
export const PROPOSE_TOOLS: readonly McpToolDefinition[] = [
	proposeEntry,
	proposeEdit,
	proposeClaim
];

/** Every tool a connected assistant or the Loremaster may be offered. Session tools join it in
 * their own card. */
export const ALL_TOOLS: readonly McpToolDefinition[] = [...READ_TOOLS, ...PROPOSE_TOOLS];

/** The import loop's tools under `import:job` (LOR-1244), with the shipped kinds. Never part of
 * `ALL_TOOLS`: a job builds its own with its universe's kinds (`createImportToolDefinitions`). */
export const IMPORT_TOOLS = createImportToolDefinitions();

/** The tools a caller holding `scopes` is offered. A transport calls this with the scopes it
 * authenticated; the in-product Loremaster passes every scope its tools need. */
export function toolsForScopes<T extends { scope: ToolScope }>(
	definitions: readonly T[],
	scopes: readonly ToolScope[]
): T[] {
	return definitions.filter((definition) => scopes.includes(definition.scope));
}
