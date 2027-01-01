<script lang="ts">
	/**
	 * LOR-2258: the GM rewrites what a card would write, in the card. What is saved is what they
	 * typed, and the card is then theirs (guardrail 2). The buttons are the card's foot.
	 */
	import { untrack } from 'svelte';
	import { splitSecretBlocks } from '@canonry/lang';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import type { EditableText } from '#lib/server/decision-card.ts';

	let {
		formId,
		draft = $bindable(),
		locale,
		onSave,
		onCancel
	}: {
		/** What the foot's save button submits. */
		formId: string;
		draft: EditableText;
		locale: Locale;
		onSave: (edit: EditableText) => void;
		onCancel: () => void;
	} = $props();

	let t = $derived(messages(locale).proposals);
	const kinds = getKindCatalogue();
	const kindLabel = (key: string) => kinds().label(key, t.diffCard.entityTypeLabel);

	let segments = $state(
		untrack(() => {
			const all = splitSecretBlocks(draft.body).map(({ kind, text }) => ({ kind, text }));
			// Decided once: a field the GM empties while typing stays where it is.
			return all.map((segment) => ({
				...segment,
				shown: segment.kind !== 'body' || segment.text.trim() !== '' || all.length === 1
			}));
		})
	);
	/** An update has no name: the keyboard starts in its first text. */
	const focusFirst = (node: HTMLElement) => {
		if (untrack(() => draft.name) === undefined) node.querySelector('textarea')?.focus();
	};
	function write() {
		draft.body = segments
			.map(({ kind, text }) => (kind === 'body' ? text : `:::${kind}\n${text}\n:::`))
			.join('\n');
	}

	let first = $state<HTMLElement | null>(null);
	$effect(() => untrack(() => first)?.focus());
</script>

<form
	id={formId}
	class="flex min-h-full flex-col gap-4 p-5 md:px-9 md:py-8"
	data-edit
	{@attach focusFirst}
	onsubmit={(event) => {
		event.preventDefault();
		onSave(draft);
	}}
	onkeydown={(event) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			onCancel();
		}
	}}
>
	{#if draft.name !== undefined}
		<label class="flex flex-col gap-1 text-meta font-semibold text-ink-2">
			{t.queue.editName}
			<Input bind:ref={first} bind:value={draft.name} required maxlength={200} />
		</label>
	{/if}
	{#if draft.type !== undefined}
		<div class="flex flex-col gap-1">
			<span class="text-meta font-semibold text-ink-2" id="{formId}-kind">{t.queue.editKind}</span>
			<Select.Root type="single" bind:value={draft.type}>
				<Select.Trigger aria-labelledby="{formId}-kind" class="w-full sm:w-64">
					{kindLabel(draft.type)}
				</Select.Trigger>
				<Select.Content>
					{#each kinds().browsable() as view (view.key)}
						<Select.Item value={view.key} label={kindLabel(view.key)}>
							{kindLabel(view.key)}
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
	{/if}
	{#if draft.newer !== undefined}
		<div class="rounded-md bg-panel-2 px-4 py-3" role="alert" data-newer>
			<p class="text-meta font-semibold text-ink-2">{t.queue.editNewer}</p>
			<p class="font-serif text-prose whitespace-pre-wrap text-ink">{draft.newer}</p>
		</div>
	{/if}
	<!-- What players do not see is written in its own tinted field, never as its fences. -->
	{#each segments as segment, i (i)}
		{#if segment.shown}
			<label
				class={[
					'flex flex-col gap-1 text-meta font-semibold text-ink-2',
					segment.kind !== 'body' && 'rounded-md bg-panel-2 p-3'
				]}
			>
				{segment.kind === 'body' ? t.queue.editText : t.queue.editHidden}
				<Textarea
					bind:value={segment.text}
					oninput={write}
					class="font-serif text-entry font-normal text-ink"
				/>
			</label>
		{/if}
	{/each}
</form>
