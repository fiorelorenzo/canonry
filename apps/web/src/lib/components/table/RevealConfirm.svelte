<!--
	LOR-2272: the question a reveal at the table asks, with what would go and what stays counted by
	the server as it is asked. Pictures and sentences that may give the plot away stay with the GM
	unless ticked. The screen may be in front
	of the players, so nothing of what would go is shown here: the reveal page does that.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import PlotWarning from '#lib/components/table/PlotWarning.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		universeSlug,
		entityId,
		slug,
		name,
		partial,
		sessionKept,
		plot,
		locale,
		onConfirm,
		onCancel
	}: {
		universeSlug: string;
		entityId: string;
		slug: string | null;
		name: string;
		/** The players know part of it, so this gives them the rest. */
		partial: boolean;
		/** The GM keeps the running session: the diary shows nothing of it. */
		sessionKept: boolean;
		plot: string[];
		locale: Locale;
		/** With `asked`, which holds the press to what was counted here. */
		onConfirm: (ticked: { pictures: boolean; marked: boolean; asked: string }) => void;
		onCancel: (event: MouseEvent) => void;
	} = $props();

	let t = $derived(messages(locale).table.who);
	let words = $derived(messages(locale).reveal);

	type Held = {
		sentences: number;
		marked: number;
		pictures: number;
		names: number;
		asked: string;
	};
	let counts = $state<Held | null>(null);
	let failed = $state(false);
	let pictures = $state(false);
	let marked = $state(false);

	$effect(() => {
		const url = `/w/${universeSlug}/table/actions?entity=${entityId}`;
		let current = true;
		counts = null;
		failed = false;
		void fetch(url, { cache: 'no-store' })
			.then(async (response) => {
				if (!response.ok) throw new Error(String(response.status));
				const held = (await response.json()) as Held;
				if (current) counts = held;
			})
			.catch(() => {
				if (current) failed = true;
			});
		return () => {
			current = false;
		};
	});

	let gets = $derived(
		counts
			? words.things({
					sentences: counts.sentences + (marked ? counts.marked : 0),
					pictures: pictures ? counts.pictures : 0
				})
			: ''
	);
	let markedToo = $derived(marked && counts ? words.markedToo(counts.marked) : '');
	let held = $derived(
		counts ? words.things({ pictures: pictures ? 0 : counts.pictures, names: counts.names }) : ''
	);

	/** The question takes the keyboard, on the answer that changes nothing, and scrolls clear of
	 * the phone's action bar. */
	function focusCancel(node: HTMLElement) {
		node.querySelector<HTMLElement>('[data-cancel]')?.focus({ preventScroll: true });
		node.scrollIntoView({ block: 'nearest' });
	}
</script>

<div use:focusCancel class="max-md:scroll-mb-44">
	<Notice tone="warn" role="alert">
		<p>{partial ? t.confirmRevealRest(name) : t.confirmReveal(name)}</p>
		{#if failed}
			<p class="mt-1 font-semibold">{t.unreachable}</p>
		{:else if !counts}
			<p class="mt-1">{t.checking}</p>
		{:else}
			{#if gets}
				<p class="mt-1">{t.gets(gets + markedToo)}</p>
			{/if}
			{#if held}
				<p class="mt-1">{t.held(held)}</p>
			{/if}
		{/if}
		{#if sessionKept}
			<p class="mt-1">{t.diaryKept}</p>
		{/if}
		{#if counts && counts.pictures > 0}
			<label class="flex min-h-11 items-center gap-3">
				<input type="checkbox" class="size-5 shrink-0 accent-ink" bind:checked={pictures} />
				{t.addPictures(counts.pictures)}
			</label>
		{/if}
		<PlotWarning sentences={plot} {locale} />
		{#if counts && counts.marked > 0}
			<label class="flex min-h-11 items-center gap-3">
				<input type="checkbox" class="size-5 shrink-0 accent-ink" bind:checked={marked} />
				{t.addMarked(counts.marked)}
			</label>
		{/if}
		{#if slug}
			<p class="mt-1">
				<InlineLink
					class="inline-flex min-h-11 items-center"
					href={resolve(`w/${universeSlug}/players/reveal/${slug}`)}
				>
					{t.choose}
				</InlineLink>
			</p>
		{/if}
		<div class="mt-2 flex flex-wrap gap-2">
			<Button
				type="button"
				class="h-11"
				disabled={!counts}
				onclick={() => counts && onConfirm({ pictures, marked, asked: counts.asked })}
			>
				{gets ? words.revealThings(gets) + markedToo : words.revealName}
			</Button>
			<Button type="button" variant="secondary" class="h-11" data-cancel onclick={onCancel}>
				{t.cancel}
			</Button>
		</div>
	</Notice>
</div>
