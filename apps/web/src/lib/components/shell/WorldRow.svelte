<script lang="ts">
	/** A world as the switcher and the list of worlds show it: its initial, its name and how
	 * big it is, with what it reads from when it is derived. */
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { UniverseSummary } from './types';

	let { universe, locale }: { universe: UniverseSummary; locale: Locale } = $props();
	const t = $derived(messages(locale).universe.switcher);
</script>

<span
	aria-hidden="true"
	class="grid size-8.5 shrink-0 place-items-center rounded-md border-[1.5px] border-ink font-bold text-ink"
>
	{Array.from(universe.name)[0]?.toLocaleUpperCase(locale)}
</span>
<span class="min-w-0 flex-1">
	<span class="block truncate text-body font-semibold text-ink">{universe.name}</span>
	<!-- The row can sit on `bg-selected`, so this line is `ink-2` and never muted (#562). -->
	<span class="block text-meta text-ink-2">
		{t.entryCount(universe.entityCount)},
		{universe.baseUniverseName
			? t.derivedFrom(universe.baseUniverseName)
			: t.kind[universe.kind].toLocaleLowerCase(locale)}
	</span>
</span>
