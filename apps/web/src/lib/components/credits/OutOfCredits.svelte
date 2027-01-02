<script lang="ts">
	/**
	 * The one answer to a press that could not be paid for (LOR-2268): what did not happen, what it
	 * costs, what is left, when the included credits come back, and the way to the plans.
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { ShellQuota } from '#lib/components/shell/types.ts';
	import type { Snippet } from 'svelte';
	import Cost from './Cost.svelte';
	import { renewalSentence } from './renewal.ts';

	let {
		title,
		cost,
		upTo = false,
		actions,
		children
	}: {
		title: string;
		/** What the press would have cost, when it is known. */
		cost?: number;
		upTo?: boolean;
		/** Other ways on, beside the plans. */
		actions?: Snippet;
		/** What else there is to say, under the figures. */
		children?: Snippet;
	} = $props();

	const data = $derived(page.data as { locale: Locale; shellQuota?: ShellQuota | null });
	const t = $derived(messages(data.locale).credits);
	const quota = $derived(data.shellQuota);
	const becomes = $derived(quota ? renewalSentence(quota.renewal, data.locale) : '');
</script>

<div role="alert" class="grid gap-2 rounded-lg bg-panel-2 p-4 text-body" data-out-of-credits>
	<p class="text-title font-semibold text-ink">{title}</p>
	<p class="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-2">
		{#if cost}
			<span class="inline-flex items-center gap-1.5">
				{t.costs}
				<Cost credits={cost} {upTo} what={t.costs} gate={false} />
			</span>
		{/if}
		{#if quota}
			<span class="inline-flex items-center gap-1.5">
				{t.have}
				<Cost
					credits={Math.max(0, quota.remaining)}
					what={t.have}
					balance
					gate={false}
				/>{#if quota.held > 0},
					<Cost credits={quota.held} what={t.have} balance gate={false} />
					{quota.heldImport ? t.heldForImport : t.heldForWork}
				{/if}
			</span>
		{/if}
	</p>
	{@render children?.()}
	{#if becomes}
		<p class="text-ink-2">{becomes}</p>
	{/if}
	<div class="flex flex-wrap gap-2">
		<Button href={resolve('settings/billing')} size="sm">{t.seePlans}</Button>
		{@render actions?.()}
	</div>
</div>
