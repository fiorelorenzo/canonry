<script lang="ts">
	/** A world as the switcher and the list of worlds show it: its initial, its name and how
	 * big it is, with what it reads from when it is derived. */
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { UniverseSummary } from './types';

	import { monogram } from './monogram.ts';
	let {
		universe,
		locale,
		large = false
	}: {
		universe: UniverseSummary;
		locale: Locale;
		/** The list of worlds, where the name is what the page is about. */
		large?: boolean;
	} = $props();
	const t = $derived(messages(locale).universe.switcher);
</script>

<span
	aria-hidden="true"
	class={[
		'grid shrink-0 place-items-center bg-selected font-serif font-bold text-ink',
		large ? 'size-16 rounded-lg text-head' : 'size-10 rounded-md'
	]}
>
	{monogram(universe.name, locale)}
</span>
<span class="min-w-0 flex-1">
	<span
		class={[
			'block text-ink',
			large ? 'font-display text-head break-words' : 'truncate text-body font-semibold'
		]}
	>
		{universe.name}
	</span>
	<!-- The row can sit on `bg-selected`, so this line is `ink-2` and never muted (#562). -->
	<span class="block text-meta text-ink-2">
		{t.entryCount(universe.entityCount)},
		{universe.baseUniverseName
			? t.derivedFrom(universe.baseUniverseName)
			: t.kind[universe.kind].toLocaleLowerCase(locale)}
	</span>
</span>
