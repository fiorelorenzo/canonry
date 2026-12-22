<script lang="ts">
	/**
	 * The face on a page of a universe, from what every page there knows: whether generation is
	 * on, what waits for a decision, a save's plan still running, the latest Ask turn and an
	 * accept just made. The dock adds what only it knows (the GM typing) and draws its own.
	 */
	import { page } from '$app/state';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import LoremasterFace from './LoremasterFace.svelte';
	import { askSignals, presenceOf } from './face.ts';
	import { pageSignals } from './page-signals.ts';
	import { loremasterSignals } from './signals.svelte.ts';

	let {
		locale,
		size = 40,
		layout = 'row',
		class: className = ''
	}: { locale: Locale; size?: number; layout?: 'row' | 'stack'; class?: string } = $props();

	const presence = $derived(
		presenceOf(
			{
				...pageSignals(page.data, loremasterSignals.counts),
				work: loremasterSignals.running > 0 ? 'drafting' : null,
				...askSignals(quickAskState.turns.at(-1)),
				accepted: loremasterSignals.accepted
			},
			messages(locale).loremaster
		)
	);
</script>

<LoremasterFace
	face={presence.face}
	sentence={presence.sentence}
	{size}
	{layout}
	class={className}
/>
