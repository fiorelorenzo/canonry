<script lang="ts">
	/**
	 * The lines of the one field, each saying what it does; the highlighted one is what Enter
	 * does. The keyboard stays in the field, which names the highlighted line to a screen reader.
	 */
	import CornerDownLeftIcon from '@lucide/svelte/icons/corner-down-left';
	import MessageCircleQuestionIcon from '@lucide/svelte/icons/message-circle-question-mark';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import PowerOffIcon from '@lucide/svelte/icons/power-off';
	import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import Cost from '#lib/components/credits/Cost.svelte';
	import OnlyYou from '#lib/components/table/OnlyYou.svelte';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import type { Line } from '#lib/command/field.svelte.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';

	let {
		id,
		lines,
		selected,
		askCredits,
		locale,
		onSelect,
		onRun
	}: {
		id: string;
		lines: Line[];
		selected: Line | null;
		askCredits: number;
		locale: Locale;
		onSelect: (line: Line) => void;
		/** A line was pressed. A line with an address is followed by the link itself. */
		onRun: (line: Line) => void;
	} = $props();

	const kinds = getKindCatalogue();

	let list = $state<HTMLDivElement>();
	$effect(() => {
		if (!selected) return;
		list?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
	});
</script>

{#snippet content(line: Line)}
	{#if line.entryKind}
		<KindSymbol kind={kinds().root(line.entryKind)} size="sm" />
	{:else if line.kind === 'ask'}
		<MessageCircleQuestionIcon class="size-6 text-muted" aria-hidden="true" />
	{:else if line.kind === 'off'}
		<PowerOffIcon class="size-6 text-muted" aria-hidden="true" />
	{:else if line.kind === 'create'}
		<PlusIcon class="size-6 text-muted" aria-hidden="true" />
	{:else if line.kind === 'text'}
		<ScrollTextIcon class="size-6 text-muted" aria-hidden="true" />
	{:else if line.icon}
		<line.icon class="size-6 text-muted" aria-hidden="true" />
	{:else}
		<GlobeIcon class="size-6 text-muted" aria-hidden="true" />
	{/if}
	<span class="min-w-0">
		<span class="block truncate">{line.words}</span>
		{#if line.sentence}
			<span class="line-clamp-2 text-meta font-normal text-muted">{line.sentence}</span>
		{/if}
	</span>
	{#if line.onlyYou}
		<OnlyYou {locale} />
	{/if}
	{#if line.alias}
		<span class="shrink-0 text-meta text-muted max-sm:hidden">
			{messages(locale).shell.command.akaHint(line.alias)}
		</span>
	{/if}
	<span class="ml-auto flex shrink-0 items-center gap-2 text-meta text-muted">
		{#if line.kind === 'ask' && askCredits > 0}
			<Cost
				credits={askCredits}
				what={messages(locale).credits.paid.answer}
				gate={selected?.key === line.key}
			/>
		{:else if line.entryKind && !line.onlyYou}
			<span class="max-sm:hidden">
				{kinds().label(line.entryKind, messages(locale).universe.index.filters.typeLabel)}
			</span>
		{/if}
		<CornerDownLeftIcon
			class={['size-4', selected?.key !== line.key && 'invisible']}
			aria-hidden="true"
		/>
	</span>
{/snippet}

<div
	bind:this={list}
	{id}
	role="listbox"
	aria-label={messages(locale).shell.command.results}
	class="grid gap-0.5"
	data-command-list
>
	{#each lines as line, index (line.key)}
		{#if line.kind === 'text' && lines[index - 1]?.kind !== 'text'}
			<div role="presentation" class="px-3 pt-2 pb-0.5 text-meta font-semibold text-muted">
				{messages(locale).shell.command.inText}
			</div>
		{/if}
		{@const props = {
			id: `${id}-${index}`,
			role: 'option',
			'aria-selected': selected?.key === line.key,
			tabindex: -1,
			onpointermove: () => onSelect(line),
			onclick: () => onRun(line),
			class: [
				'flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 text-left text-body text-ink',
				selected?.key === line.key && 'bg-panel-2 font-semibold'
			]
		}}
		{#if line.href === null}
			<button type="button" {...props}>{@render content(line)}</button>
		{:else}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by `Field` -->
			<a href={line.href} {...props}>{@render content(line)}</a>
		{/if}
	{/each}
</div>
