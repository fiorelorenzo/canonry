<script lang="ts">
	/** `/dev/ui`'s Loremaster: every state, the whole figure and the close cut he wears at the
	 * sizes the product draws him, each with its sentence, on the page's and on amber ground. */
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import LoremasterFace from './LoremasterFace.svelte';
	import { FACE_STATES, type FaceState } from '@canonry/tokens/loremaster-face';
	import { presenceOf, type LoremasterSignals } from './face.ts';

	let { locale }: { locale: Locale } = $props();

	/** Nothing in the product greets yet, so that one has no signal to come from. */
	const SIGNALS: Record<Exclude<FaceState, 'greeting'>, LoremasterSignals> = {
		idle: {},
		listening: { listening: true },
		searching: { work: 'searching' },
		thinking: { work: 'thinking' },
		reading: { work: 'reading' },
		drafting: { work: 'drafting' },
		waiting: { pending: 3 },
		done: { accepted: true },
		sorry: { failed: true },
		asleep: { aiOff: true },
		table: { table: true }
	};

	const all = $derived.by(() => {
		const t = messages(locale).loremaster;
		return FACE_STATES.map((state) =>
			state === 'greeting' ? { face: state, sentence: t.greeting } : presenceOf(SIGNALS[state], t)
		);
	});
</script>

<h3 class="mt-6 mb-2 text-title font-semibold text-ink">Loremaster (RD5)</h3>
<div class="rounded border border-line bg-panel p-4">
	<ul class="m-0 grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-3">
		{#each all as presence (presence.face)}
			<li><LoremasterFace {...presence} size={132} layout="stack" /></li>
		{/each}
	</ul>
	{#each [28, 40] as size (size)}
		<ul
			class="m-0 mt-6 grid list-none grid-cols-1 gap-3 border-t border-line p-0 pt-4 sm:grid-cols-2"
		>
			{#each all as presence (presence.face)}
				<li><LoremasterFace {...presence} {size} name="{presence.face}, {size}px" /></li>
			{/each}
		</ul>
	{/each}
	<ul class="m-0 mt-6 grid list-none grid-cols-2 gap-3 rounded bg-lore-bg p-4 sm:grid-cols-3">
		{#each all as presence (presence.face)}
			<li><LoremasterFace {...presence} size={56} layout="stack" /></li>
		{/each}
	</ul>
</div>
