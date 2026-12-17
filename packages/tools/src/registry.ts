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
import type { AnyToolDefinition, ToolScope } from './tool.js';

/** The read tools, all under `canon:read`. They never write: `registry.test.ts` holds each to
 * `readOnlyHint` and runs them against a database that refuses writes. */
export const READ_TOOLS: readonly AnyToolDefinition[] = [
	searchCanon,
	getEntry,
	listEntries,
	entityClaims,
	neighbours,
	worldAtSession,
	openFlags,
	pendingProposals
];

/** The propose tools, all under `canon:propose` (LOR-1313). Each files a proposal and writes
 * nothing else, requires evidence it checks against the world, and records the call's origin on
 * what it files; `propose-tools.test.ts` holds them to that. */
export const PROPOSE_TOOLS: readonly AnyToolDefinition[] = [
	proposeEntry,
	proposeEdit,
	proposeClaim
];

/** Every tool this package defines. Session tools join it in their own card. */
export const ALL_TOOLS: readonly AnyToolDefinition[] = [...READ_TOOLS, ...PROPOSE_TOOLS];

/** The tools a caller holding `scopes` is offered. A transport calls this with the scopes it
 * authenticated; the in-product Loremaster passes every scope its tools need. */
export function toolsForScopes(
	definitions: readonly AnyToolDefinition[],
	scopes: readonly ToolScope[]
): AnyToolDefinition[] {
	return definitions.filter((definition) => scopes.includes(definition.scope));
}
