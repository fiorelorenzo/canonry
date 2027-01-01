/** What the Loremaster is doing where the one field stands, for his face on it. */
import { askSignals, type LoremasterSignals } from '#lib/components/loremaster/face.ts';
import { pageSignals } from '#lib/components/loremaster/page-signals.ts';
import { loremasterSignals } from '#lib/components/loremaster/signals.svelte.ts';
import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';

export function fieldSignals(data: Parameters<typeof pageSignals>[0]): LoremasterSignals {
	return {
		...pageSignals(data, loremasterSignals.counts),
		work: loremasterSignals.running > 0 ? 'drafting' : null,
		...askSignals(quickAskState.turns.at(-1)),
		accepted: loremasterSignals.accepted,
		listening: quickAskState.draft.trim().length > 0
	};
}
