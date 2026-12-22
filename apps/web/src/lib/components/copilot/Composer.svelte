<script lang="ts">
	/**
	 * Where a question is written, with how long an answer should be and what it costs. The box
	 * itself is the palette's own, docked (#285), so there is one implementation of it.
	 */
	import CommandPalette from '#lib/components/palette/CommandPalette.svelte';
	import { Segmented } from '#lib/components/ui/segmented/index.ts';
	import type { UniverseSummary } from '#lib/components/shell/types.ts';
	import { ASK_DETAIL_LEVELS, type AskDetailLevel } from '#lib/ask/stream.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { quickAskState } from './quick-ask-state.svelte.ts';

	let {
		universeSlug,
		universes,
		locale,
		aiEnabled,
		askCredits,
		compact = false,
		question = $bindable(''),
		onAsk
	}: {
		universeSlug: string;
		universes: UniverseSummary[];
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		/** The pane beside a page, where the levels are a list rather than a row. */
		compact?: boolean;
		question?: string;
		onAsk: (question: string) => void;
	} = $props();

	const t = $derived(messages(locale).universe.ask);
	const options = $derived(ASK_DETAIL_LEVELS.map((id) => ({ value: id, label: t.levels[id] })));
	const uid = $props.id();
</script>

<div class="grid gap-2">
	{#if aiEnabled}
		<div class="flex flex-wrap items-center gap-2">
			<label for="{uid}-level" class={['text-meta text-ink-2', !compact && 'sm:hidden']}>
				{t.detailLevelLabel}
			</label>
			<select
				id="{uid}-level"
				class={[
					'min-h-8 rounded-md border border-line-2 bg-field px-2 text-meta text-ink',
					!compact && 'sm:hidden'
				]}
				value={quickAskState.detailLevel}
				onchange={(event) =>
					(quickAskState.detailLevel = event.currentTarget.value as AskDetailLevel)}
			>
				{#each options as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
			{#if !compact}
				<Segmented
					name="{uid}-levels"
					value={quickAskState.detailLevel}
					onchange={(value) => (quickAskState.detailLevel = value as AskDetailLevel)}
					{options}
					ariaLabel={t.detailLevelLabel}
					class="hidden sm:inline-flex"
				/>
			{/if}
		</div>
	{/if}
	<CommandPalette
		mode="universe"
		{universeSlug}
		{universes}
		{locale}
		placement="docked"
		placeholder={aiEnabled ? undefined : t.off.placeholder}
		bind:query={question}
		{onAsk}
	/>
	<p class="text-meta text-muted">
		{aiEnabled ? `${t.price(askCredits)} ${t.priceWriting}` : t.freeSearch}
	</p>
</div>
