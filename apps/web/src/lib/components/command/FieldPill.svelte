<script lang="ts">
	/**
	 * The one field closed (LOR-2256): the same words in the same place on every page, at the
	 * foot on a wide screen and in the top bar on a phone. What the Loremaster is doing is his
	 * face, and what waits is a figure on it; the words never change.
	 */
	import { page } from '$app/state';
	import SearchIcon from '@lucide/svelte/icons/search';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { presenceOf } from '#lib/components/loremaster/face.ts';
	import { openField } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { formatShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { cn } from '#lib/utils/cn.ts';
	import { fieldSignals } from './signals.ts';

	let {
		locale,
		lore,
		variant,
		element = $bindable(null),
		onclick = openField
	}: {
		locale: Locale;
		/** The Loremaster is here to be asked: a world, off the table. */
		lore: boolean;
		variant: 'foot' | 'bar';
		element?: HTMLButtonElement | null;
		onclick?: () => void;
	} = $props();

	const uid = $props.id();
	const words = $derived(messages(locale).shell.command);
	const signals = $derived(fieldSignals(page.data));
	const presence = $derived(presenceOf(signals, messages(locale).loremaster));
	const waiting = $derived(lore ? (signals.pending ?? 0) : 0);
	const paletteShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'palette')!;
</script>

<button
	bind:this={element}
	type="button"
	class={cn(
		'relative flex items-center rounded-full text-left text-meta font-semibold whitespace-nowrap text-ink',
		variant === 'foot'
			? 'h-12 w-full gap-2 pr-3 pl-1.5 hover:bg-panel-2'
			: 'h-11 shrink-0 gap-1.5 bg-panel pr-3 pl-1 transition-transform active:scale-95'
	)}
	aria-keyshortcuts="Control+K Meta+K"
	data-pill={variant}
	{onclick}
>
	<span class="relative grid size-9 shrink-0 place-items-center">
		{#if lore}
			<LoremasterFace
				face={presence.face}
				sentence={presence.sentence}
				sentenceId="{uid}-state"
				size={36}
				figureClass="size-9!"
				class="pointer-events-none [&>span:last-child]:sr-only"
			/>
		{:else}
			<SearchIcon class="size-5 text-muted" aria-hidden="true" />
		{/if}
		{#if waiting > 0}
			<span
				class="absolute -top-1 -right-1.5 min-w-5 rounded-full bg-lore-fill px-1 text-center text-meta leading-5 font-bold text-on-lore-fill tabular-nums"
				aria-hidden="true"
				data-pill-badge
			>
				{waiting}
			</span>
		{/if}
	</span>
	<span class={variant === 'foot' ? 'min-w-0 flex-1' : ''}>{words.pill}</span>
	{#if variant === 'foot'}
		<kbd class="shrink-0 rounded-xs bg-control px-1.5 font-mono text-meta font-normal text-ink-2">
			{formatShortcut(paletteShortcut)}
		</kbd>
	{/if}
</button>
