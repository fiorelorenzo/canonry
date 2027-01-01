/** The signals a universe's own layout load carries, the fresher counts winning when a
 * refresh has read them for that universe since. */
import type { ImportSign } from '#lib/components/import/sign.ts';
import type { LoremasterSignals } from './face.ts';
import type { LoremasterCounts } from './signals.svelte.ts';

export interface LoremasterPageData {
	universeSlug?: string;
	loremaster?: { aiEnabled: boolean; savePlanRunning: boolean };
	navCounts?: { proposals: number };
	importSign?: ImportSign | null;
}

export function pageSignals(
	data: LoremasterPageData,
	counts: LoremasterCounts | null
): Required<Pick<LoremasterSignals, 'aiOff' | 'savePlan' | 'pending'>> {
	const fresh = counts?.universeSlug === data.universeSlug ? counts : null;
	return {
		aiOff: data.loremaster?.aiEnabled === false,
		savePlan: fresh?.savePlanRunning ?? data.loremaster?.savePlanRunning ?? false,
		pending: fresh?.pending ?? data.navCounts?.proposals ?? 0
	};
}
