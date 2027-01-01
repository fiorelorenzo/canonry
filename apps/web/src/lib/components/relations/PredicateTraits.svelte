<script lang="ts">
	/**
	 * LOR-1231: what a predicate is beyond its words, as a row of chips: the characteristics it
	 * has (symmetric, transitive, functional, temporal), how it reads backwards when that is a
	 * predicate of its own, and the type of value it holds when its object is a value. One
	 * component for the catalogue's rows and the proposal card, so a predicate reads the same
	 * wherever it is shown. A predicate with none shows `noTraits` rather than nothing, so an
	 * empty cell is never ambiguous between "none" and "not loaded".
	 *
	 * The list is named (`label`) for a screen reader, and each chip carries its one-line meaning
	 * as a `title`. Chips are words, not colours: nothing here is told apart by hue alone.
	 */
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import type { Messages } from '#lib/i18n/index.ts';
	import { characteristicFlags, type PredicateCharacteristics } from '#lib/predicates.ts';

	let {
		value,
		t,
		label
	}: {
		value: PredicateCharacteristics;
		t: Messages['universe']['relations']['predicate'];
		/** The list's accessible name, already worded for the predicate it describes. */
		label: string;
	} = $props();

	// Each flag's meaning is a description its chip points at, so a keyboard or touch reader
	// gets it too: a `title` alone is hover-only.
	const uid = $props.id();
	const flags = $derived(characteristicFlags(value));
	/** The inverse chip is only worth showing for a pair: a symmetric predicate's inverse is
	 * itself, which its own `symmetric` chip already says. */
	const pairedLabel = $derived(
		value.inverse?.kind === 'other'
			? value.inverse.label !== null
				? t.inverseOther(value.inverse.label)
				: t.inverseOtherUnnamed
			: null
	);
	const empty = $derived(
		flags.length === 0 && pairedLabel === null && value.objectKind === 'entity'
	);
</script>

{#if empty}
	<!-- Nothing to draw: a screen reader still hears that there is none. -->
	<span class="sr-only">{t.noTraits}</span>
{:else}
	<ul class="flex flex-wrap gap-1" aria-label={label}>
		{#if value.objectKind === 'literal' && value.valueType}
			<li>
				<Badge variant="secondary">{t.literalChip(t.valueType[value.valueType])}</Badge>
			</li>
		{/if}
		{#each flags as flag (flag)}
			<li>
				<Badge variant="secondary" title={t.flag[flag].hint} aria-describedby="{uid}-{flag}">
					{t.flag[flag].label}
				</Badge>
				<span id="{uid}-{flag}" class="sr-only">{t.flag[flag].hint}</span>
			</li>
		{/each}
		{#if pairedLabel}
			<li><Badge variant="secondary">{pairedLabel}</Badge></li>
		{/if}
	</ul>
{/if}
