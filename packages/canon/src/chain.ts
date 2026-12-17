import type { DerivationRule } from './types.js';

// Guardrail 3 for a derived claim: it shows the chain that produced it. A derived claim stores
// the premises it stands on one step down (`claim_premise`); a chain is those premises followed
// down to the claims somebody wrote.

/** One claim in a chain: a stated claim has no rule and no premises. */
export interface ChainNode {
	id: string;
	rule: DerivationRule | null;
	premiseIds: readonly string[];
}

/** The claims a derived claim stands on, in the order to read them: each claim after its own
 * premises, the claim asked about last, each named once. A premise that is not in `nodes` is read
 * as a stated claim. The walk keeps what it has seen, so a premise table that ever held a cycle
 * would end the walk instead of running it. */
export function chainOrder(rootId: string, nodes: ReadonlyMap<string, ChainNode>): string[] {
	const order: string[] = [];
	const seen = new Set<string>();
	const visit = (id: string): void => {
		if (seen.has(id)) return;
		seen.add(id);
		for (const premiseId of nodes.get(id)?.premiseIds ?? []) visit(premiseId);
		order.push(id);
	};
	visit(rootId);
	return order;
}
