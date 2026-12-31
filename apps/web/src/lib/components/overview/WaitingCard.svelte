<script lang="ts">
	/**
	 * What waits to be decided, on the overview (LV1): how many, the first of them by name, and
	 * the way to the queue. It only points there and decides nothing (guardrail 1, RD8). Amber
	 * and the Loremaster while generation is on; a plain surface when it is off, since he loses
	 * the amber then (RD5).
	 */
	import { resolve } from '$app/paths';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { itemKind, queueHref, type QueueItem } from '#lib/components/proposals/queue.js';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.ts';

	let {
		slug,
		total,
		first,
		sources,
		aiEnabled,
		locale,
		class: className
	}: {
		slug: string;
		total: number;
		/** The first few, in the queue's order. */
		first: Array<Pick<QueueItem, 'id' | 'title' | 'card' | 'kind' | 'endsTie' | 'manySides'>>;
		/** Where they came from, in words. */
		sources: string;
		aiEnabled: boolean;
		locale: Locale;
		class?: string;
	} = $props();

	const all = $derived(messages(locale));
	const t = $derived(all.universe.index.home);
	// A line lights up on the ground the card has: amber while the Loremaster writes.
	const lineInk = $derived(
		aiEnabled ? 'hover:bg-on-lore-fill/10 focus-visible:outline-on-lore-fill' : 'hover:bg-panel-2'
	);
</script>

<Card
	as="section"
	tone={aiEnabled ? 'lore' : 'default'}
	class={cn('flex flex-col p-6 md:p-7', className)}
	data-home="waiting"
>
	<h2>
		<span class="sr-only">{t.waitingCount(total)}</span>
		<span aria-hidden="true" class="block font-display text-figure">{total}</span>
		<span aria-hidden="true" class="mt-2 block text-title font-bold">{t.waitingLabel}</span>
	</h2>
	<p class="mt-1 text-body">{sources}</p>
	<ul class="-mx-3 mt-4 flex flex-col">
		{#each first as item (item.id)}
			<li>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- queueHref resolves -->
				<a
					href={queueHref(slug, { item: item.id })}
					class={[
						'flex min-h-12 flex-col justify-center rounded-lg px-3 py-1.5 transition-all active:scale-[0.98]',
						lineInk
					]}
				>
					<span class="truncate font-serif text-title font-semibold">
						{item.title ?? all.proposals.diffCard.newEntry}
					</span>
					<span class="truncate text-meta">{itemKind(item, all.proposals)}</span>
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</li>
		{/each}
	</ul>
	<div class="mt-auto flex items-end justify-between gap-3 pt-5">
		<Button
			href={resolve(`w/${slug}/proposals`)}
			class={aiEnabled
				? 'min-h-13 bg-on-lore-fill px-7 text-lore-fill hover:bg-on-lore-fill hover:brightness-125 focus-visible:outline-on-lore-fill'
				: 'min-h-13 px-7'}
		>
			{t.decide}
		</Button>
		{#if aiEnabled}
			<LoremasterFace
				face="waiting"
				size={104}
				sentence={all.loremaster.waiting(total)}
				class="-mr-2 -mb-6 md:-mb-7 [&>span:last-child]:sr-only"
			/>
		{/if}
	</div>
</Card>
