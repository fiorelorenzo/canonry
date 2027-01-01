<!--
	LOR-2283: the question a reveal asks, with the words the players would read, counted by the
	server as it is asked (LOR-2272). Pictures and sentences that may give the plot away stay
	with the GM unless ticked. Nothing is revealed by Enter: hold, or Ctrl or Cmd and Enter.
-->
<script lang="ts">
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import type { IndexedEntry } from '#lib/desk/world.ts';
	import HoldButton from './HoldButton.svelte';

	let {
		slug,
		entry,
		sentence,
		offline,
		locale,
		onconfirm,
		oncancel
	}: {
		slug: string;
		entry: IndexedEntry;
		/** One sentence of the entry, or the whole of it. */
		sentence: string | null;
		offline: boolean;
		locale: Locale;
		/** Resolves to why it did not happen, or `null`. */
		onconfirm: (ticked: { pictures: boolean; marked: boolean }) => Promise<string | null>;
		oncancel: () => void;
	} = $props();

	const m = $derived(messages(locale));
	const t = $derived(m.desk.reveal);
	const who = $derived(m.table.who);
	const words = $derived(m.reveal);

	type Offer = {
		sentences: number;
		marked: number;
		pictures: number;
		names: number;
		text: string[];
		markedText: string[];
	};
	let offer = $state<Offer | null>(null);
	let pictures = $state(false);
	let marked = $state(false);
	let failed = $state<string | null>(null);
	let busy = $state(false);

	async function ask() {
		failed = null;
		const one = sentence ? `&sentence=${encodeURIComponent(sentence)}` : '';
		try {
			const response = await fetch(`/w/${slug}/table/actions?entity=${entry.id}${one}`, {
				cache: 'no-store'
			});
			if (!response.ok) throw new Error(String(response.status));
			offer = (await response.json()) as Offer;
		} catch {
			failed = t.offline;
		}
	}

	$effect(() => {
		void ask();
	});

	const held = $derived(
		offer ? words.things({ pictures: pictures ? 0 : offer.pictures, names: offer.names }) : ''
	);
	const text = $derived(offer ? [...offer.text, ...(marked ? offer.markedText : [])] : []);
	const ready = $derived(offer !== null && !offline && !busy && !(sentence && !offer.sentences));

	async function confirm() {
		if (!ready) return;
		busy = true;
		failed = await onconfirm({ pictures, marked });
		busy = false;
		if (failed) void ask();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			void confirm();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			oncancel();
		}
	}
</script>

<svelte:window {onkeydown} />

<div class="flex flex-col gap-3 p-4 md:p-5" data-reveal-card>
	<p class="text-body font-semibold text-ink">
		{entry.players === 'part' && !sentence ? who.confirmRevealRest(entry.name) : t.lead}
	</p>
	<blockquote class="max-h-[40dvh] overflow-y-auto rounded-lg bg-panel px-5 py-4">
		<p class="font-display text-head text-ink">{entry.name}</p>
		{#if !offer}
			<p class="mt-1 text-body text-muted" role="status">{t.loading}</p>
		{:else if text.length === 0}
			<p class="mt-1 text-body text-ink-2">{t.nameOnly}</p>
		{:else}
			<p class="mt-1 font-serif text-prose text-ink">{text.join(' ')}</p>
		{/if}
	</blockquote>
	{#if offer}
		{#if offer.pictures > 0}
			<label class="flex min-h-11 items-center gap-3 text-body text-ink">
				<input type="checkbox" class="size-5 shrink-0 accent-primary" bind:checked={pictures} />
				{who.addPictures(offer.pictures)}
			</label>
		{/if}
		{#if offer.marked > 0}
			<label class="flex min-h-11 items-center gap-3 text-body text-ink">
				<input type="checkbox" class="size-5 shrink-0 accent-primary" bind:checked={marked} />
				{who.addMarked(offer.marked)}
			</label>
		{/if}
		{#if held}
			<p class="text-meta text-muted">{who.held(held)}</p>
		{/if}
	{/if}
	{#if offline}
		<Notice tone="warn" role="status">{t.offline}</Notice>
	{:else if failed}
		<Notice tone="danger" role="alert">{failed}</Notice>
	{/if}
	<div class="flex flex-wrap items-center gap-2">
		<HoldButton disabled={!ready} onheld={confirm} class="min-h-12 grow md:grow-0">
			{t.hold}
		</HoldButton>
		<Button type="button" variant="ghost" class="min-h-12" onclick={oncancel} data-cancel>
			{t.cancel}
		</Button>
		<span
			class="ml-auto hidden text-meta text-muted md:inline pointer-coarse:hidden"
			aria-hidden="true"
		>
			Ctrl ↵
		</span>
	</div>
</div>
