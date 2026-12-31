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
	class={cn(
		'@container relative flex flex-col overflow-hidden px-6 pt-6 md:px-7 md:pt-7',
		className
	)}
	data-home="waiting"
>
	<!-- He is sized from the card's own width, which the Ask pane narrows: the button and
	     he share a row, so he takes what it leaves. -->
	<!-- While he can write he stands on the card's lower edge, his table running along it.
	     The words and the button keep a column of their own: under them on a narrow card,
	     beside him on a wide one. -->
	<div
		class={['grid flex-1 grid-rows-[1fr_auto]', aiEnabled ? 'grid-cols-[1fr_auto]' : 'grid-cols-1']}
	>
		<div class={['col-span-full min-w-0', aiEnabled && '@2xl:col-span-1']}>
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
		</div>
		<div class="relative z-10 col-start-1 row-start-2 self-end pt-4 pb-7">
			<Button
				href={resolve(`w/${slug}/proposals`)}
				class={aiEnabled
					? 'min-h-13 bg-on-lore-fill px-7 text-lore-fill hover:bg-on-lore-fill hover:brightness-125 focus-visible:outline-on-lore-fill'
					: 'min-h-13 px-7'}
			>
				{t.decide}
			</Button>
		</div>
		{#if aiEnabled}
			<div
				class="relative z-10 col-start-2 row-start-2 -mr-6 self-end md:-mr-5 @2xl:row-span-2 @2xl:row-start-1 @2xl:mr-0"
			>
				<!-- The arch keeps his hat apart from the card's amber. -->
				<span class="absolute inset-x-3 top-0 bottom-0 rounded-t-full bg-lore-shade"></span>
				<LoremasterFace
					face="waiting"
					size={268}
					sentence={all.loremaster.waiting(total)}
					figureClass="relative h-auto! w-[min(268px,calc(100cqw-6rem))]! aspect-[940/910] max-md:w-[min(207px,calc(100cqw-6rem))]! [&>svg]:size-full"
					class="gap-0 [&>span:last-child]:sr-only"
				/>
			</div>
		{/if}
	</div>
	{#if aiEnabled}
		<!-- His table's height in the drawing: 60 of its 910 units. -->
		<span
			class="absolute inset-x-0 bottom-0 h-[calc(min(268px,100cqw-6rem)*0.064)] bg-sage-table max-md:h-[calc(min(207px,100cqw-6rem)*0.064)]"
			aria-hidden="true"
		></span>
	{/if}
</Card>
