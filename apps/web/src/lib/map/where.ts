/** LOR-2235: what a predicate says about where something is (see `places.ts` for the rule). */
import { CONTAINMENT_PREDICATE_KEY, LOCATION_PREDICATE_KEY } from '@canonry/canon';
import type { Where } from '@canonry/map';

/** Only the two shipped predicates: a GM's own "located in" is a label like any other. */
export function whereOf(key: string, shipped: boolean): Where | undefined {
	if (!shipped) return undefined;
	if (key === LOCATION_PREDICATE_KEY) return 'at';
	if (key === CONTAINMENT_PREDICATE_KEY) return 'within';
	return undefined;
}
