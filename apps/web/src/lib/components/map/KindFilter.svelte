<script lang="ts">
	/**
	 * LOR-2269: the card of the map: the kinds the world has, each with how many there are and
	 * one press to take it off the map or put it back, and under "How to read it" the lines'
	 * legend. Open beside a wide map, behind one button on a narrow one.
	 */
	import type { Snippet } from 'svelte';
	import ChevronIcon from '@lucide/svelte/icons/chevron-down';
	import FilterIcon from '@lucide/svelte/icons/list-filter';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { MAP_KINDS, type MapData, type MapKind } from '@canonry/map';

	let {
		counts,
		hidden,
		wide,
		locale,
		legend,
		ontoggle
	}: {
		/** Empty where the view has no filter, as the places one. */
		counts: MapData['counts'];
		hidden: ReadonlySet<MapKind>;
		wide: boolean;
		locale: Locale;
		legend: Snippet;
		ontoggle: (kind: MapKind) => void;
	} = $props();

	const t = $derived(messages(locale).map);
	const kindName = $derived(messages(locale).universe.kinds.entityTypeLabel);
	const kinds = $derived(MAP_KINDS.filter((kind) => counts[kind]));
	const off = $derived(kinds.filter((kind) => hidden.has(kind)).length);
	/** The card on a narrow map, and the legend in it. */
	let open = $state(false);
	let reading = $state(false);
	let button: HTMLButtonElement | undefined = $state();

	function key(event: KeyboardEvent) {
		if (event.key !== 'Escape' || wide || !open) return;
		event.stopPropagation();
		open = false;
		button?.focus();
	}
	const ROW =
		'flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 text-meta hover:bg-frame';
</script>

<!-- Escape on anything inside closes the card of a narrow map. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="relative" onkeydown={key}>
	{#if !wide}
		<button
			bind:this={button}
			type="button"
			class="flex h-12 cursor-pointer items-center gap-2 rounded-2xl bg-panel px-4 text-body text-ink"
			aria-expanded={open}
			onclick={() => (open = !open)}
		>
			<FilterIcon aria-hidden="true" class="size-4" />
			{kinds.length ? t.filter(off) : t.howToRead}
		</button>
	{/if}
	{#if wide || open}
		<div
			class={[
				'flex w-48 flex-col rounded-2xl bg-panel p-0.5',
				!wide &&
					'absolute top-full right-0 z-20 mt-2 float-edge @max-[420px]:right-auto @max-[420px]:-left-4'
			]}
		>
			{#if kinds.length}
				<ul aria-label={t.filterByKind}>
					{#each kinds as kind (kind)}
						{@const shown = !hidden.has(kind)}
						<li>
							<button
								type="button"
								aria-pressed={shown}
								aria-label={t.kindCount(kindName(kind), counts[kind]!)}
								data-kind-filter={kind}
								class={[ROW, 'tabular-nums', shown ? 'text-ink' : 'text-ink-2']}
								onclick={() => ontoggle(kind)}
							>
								<KindSymbol {kind} size="sm" class={shown ? '' : 'opacity-30'} />
								<span class={['flex-1 text-left', shown ? '' : 'line-through']}>
									{kindName(kind)}
								</span>
								<span class={shown ? '' : 'line-through'}>{counts[kind]}</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
			{#if wide || kinds.length}
				<button
					type="button"
					class={[ROW, 'justify-between text-ink-2']}
					aria-expanded={reading}
					onclick={() => (reading = !reading)}
				>
					{t.howToRead}
					<ChevronIcon
						aria-hidden="true"
						class={['size-4 transition-transform', reading && 'rotate-180']}
					/>
				</button>
			{/if}
			{#if reading || (!wide && !kinds.length)}
				<ul class="flex flex-col gap-1.5 px-2.5 pb-2 text-meta text-ink-2">
					{@render legend()}
				</ul>
			{/if}
		</div>
	{/if}
</div>
