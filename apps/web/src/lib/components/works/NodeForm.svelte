<script lang="ts">
	/**
	 * Adds an act, a chapter, a scene or an encounter to a work: at its root from the Campaign
	 * page, under a node from that node's page. `kind` is a vocabulary the product ships, so it
	 * is the Select (O4 = B).
	 *
	 * **Without JavaScript this form keeps working.** The Select is a popover, which cannot
	 * open without it, so `ui/native-fallback` renders a real `<select>` inside `<noscript>`
	 * and the trigger is marked `data-js-only` so only one of the two is ever present.
	 */
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { NativeFallback } from '#lib/components/ui/native-fallback/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		action,
		work,
		message,
		locale
	}: {
		/** The form action that creates the node. */
		action: string;
		/** The work's slug, for a page that is not already under it. */
		work?: string;
		/** What the action refused it with. */
		message?: string;
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).works);
	const uid = $props.id();

	const kindOptions = $derived(Object.entries(t.kinds).map(([value, label]) => ({ value, label })));
	let kind = $state('scene');
	const kindLabel = $derived(kindOptions.find((option) => option.value === kind)?.label ?? kind);
	let adding = $state(false);
</script>

<form
	method="POST"
	{action}
	class="flex flex-col gap-3"
	use:enhance={() => {
		adding = true;
		return async ({ update }) => {
			await update();
			adding = false;
		};
	}}
>
	{#if work}
		<input type="hidden" name="work" value={work} />
	{/if}
	<label class="flex flex-col gap-1 text-body text-ink-2">
		{t.tree.titleLabel}
		<Input name="title" class="h-11" required />
	</label>
	<div class="flex flex-col gap-1 text-body text-ink-2">
		<label for="{uid}-kind">{t.tree.kindLabel}</label>
		<div data-js-only>
			<Select.Root type="single" bind:value={kind}>
				<Select.Trigger id="{uid}-kind" class="h-11 w-full">{kindLabel}</Select.Trigger>
				<Select.Content>
					{#each kindOptions as option (option.value)}
						<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
		<NativeFallback name="kind" value={kind} options={kindOptions} label={t.tree.kindLabel} />
	</div>
	{#if message}
		<p class="text-body text-danger">{message}</p>
	{/if}
	<Button
		type="submit"
		variant="secondary"
		class="h-11 w-fit"
		busy={adding}
		busyLabel={t.tree.addingNode}
	>
		{t.tree.addNodeButton}
	</Button>
</form>
