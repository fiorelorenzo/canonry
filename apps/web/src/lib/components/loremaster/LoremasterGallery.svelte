<script lang="ts">
	/** `/dev/ui`'s row of the nine expressions, both cuts, each with its sentence. */
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import LoremasterFace from './LoremasterFace.svelte';
	import { FACE_STATES } from '@canonry/tokens/loremaster-face';
	import { presenceOf, type LoremasterSignals } from './face.ts';

	let { locale }: { locale: Locale } = $props();

	const SIGNALS: Record<(typeof FACE_STATES)[number], LoremasterSignals> = {
		idle: {},
		listening: { listening: true },
		reading: { work: 'reading' },
		drafting: { work: 'drafting' },
		waiting: { pending: 3 },
		done: { accepted: true },
		sorry: { failed: true },
		asleep: { aiOff: true },
		table: { table: true }
	};

	const all = $derived(
		FACE_STATES.map((state) => presenceOf(SIGNALS[state], messages(locale).loremaster))
	);
</script>

<h3 class="mt-6 mb-2 text-title font-semibold text-ink">Loremaster (RD5)</h3>
<div class="rounded border border-line bg-panel p-4">
	<ul class="m-0 grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-3">
		{#each all as presence (presence.face)}
			<li><LoremasterFace {...presence} size={96} layout="stack" /></li>
		{/each}
	</ul>
	<ul class="m-0 mt-6 flex list-none flex-col gap-3 border-t border-line p-0 pt-4">
		{#each all as presence (presence.face)}
			<li><LoremasterFace {...presence} size={28} name={presence.face} /></li>
		{/each}
	</ul>
</div>
