<script lang="ts">
	/**
	 * Where a question is written, with how long an answer should be. Its
	 * send button says what it costs. The box
	 * itself is the palette's own, docked (#285), so there is one implementation of it.
	 */
	import Cost from '#lib/components/credits/Cost.svelte';
	import CommandPalette from '#lib/components/palette/CommandPalette.svelte';
	import { Segmented } from '#lib/components/ui/segmented/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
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
		autofocus = true,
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
		/** Off on the Ask page, which is there to be read: a phone would open its keyboard. */
		autofocus?: boolean;
		question?: string;
		onAsk: (question: string) => void;
	} = $props();

	const t = $derived(messages(locale).universe.ask);
	const options = $derived(ASK_DETAIL_LEVELS.map((id) => ({ value: id, label: t.levels[id] })));
	const uid = $props.id();
</script>

{#snippet price()}
	<Cost
		credits={askCredits}
		what={messages(locale).credits.paid.answer}
		gate={question.trim().length > 0}
		class="text-meta font-normal text-muted"
	/>
{/snippet}

<div class="grid gap-2">
	{#if aiEnabled}
		<div class="flex flex-wrap items-center gap-2">
			<label for="{uid}-level" class={['text-meta text-ink-2', !compact && 'sm:hidden']}>
				{t.detailLevelLabel}
			</label>
			<Select.Root
				type="single"
				value={quickAskState.detailLevel}
				onValueChange={(value) => (quickAskState.detailLevel = value as AskDetailLevel)}
			>
				<Select.Trigger id="{uid}-level" size="sm" class={[!compact && 'sm:hidden']}>
					{t.levels[quickAskState.detailLevel]}
				</Select.Trigger>
				<Select.Content>
					{#each options as option (option.value)}
						<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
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
		{autofocus}
		bind:query={question}
		{onAsk}
		sendMark={aiEnabled ? price : undefined}
	/>
</div>
