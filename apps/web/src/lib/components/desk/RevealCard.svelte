<!--
	LOR-2283: the question a reveal asks, with the words the players would read, counted by the
	server as it is asked (LOR-2272). Pictures and sentences that may give the plot away stay
	with the GM unless ticked. Nothing is revealed by Enter: hold, or Ctrl or Cmd and Enter.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { plainWords, secretSpans } from '@canonry/lang';
	import PublicEntryView from '#lib/components/players/PublicEntryView.svelte';
	import type { PublicEntryPage } from '#lib/server/players.ts';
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
		onconfirm: (ticked: {
			pictures: boolean;
			marked: boolean;
			asked: string;
			secret?: string;
		}) => Promise<string | null>;
		oncancel: () => void;
	} = $props();

	const m = $derived(messages(locale));
	const t = $derived(m.desk.reveal);
	const who = $derived(m.table.who);
	const words = $derived(m.reveal);

	const bare = (text: string) =>
		plainWords(text)
			.replace(/^[-*]\s+/, '')
			.toLocaleLowerCase();
	const sameWords = (a: string, b: string) => bare(a) === bare(b);

	type Offer = {
		sentences: number;
		marked: number;
		pictures: number;
		names: number;
		/** The one sentence asked about is a secret. */
		secret?: boolean;
		/** LOR-2289: that secret, as they will read it, and what names the press that gives it. */
		give?: { text: string; asked: string } | null;
		/** Their page as it would be, and the name of what could go. */
		page: PublicEntryPage | null;
		asked: string;
	};
	let offer = $state<Offer | null>(null);
	let pictures = $state(false);
	let marked = $state(false);
	let failed = $state<string | null>(null);
	let busy = $state(false);

	let asked = 0;
	/** The page for these ticks is on its way. */
	let reading = $state(true);

	async function ask(ticked: { pictures: boolean; marked: boolean }) {
		const mine = ++asked;
		reading = true;
		// A request's address, never state.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const query = new URLSearchParams({ entity: entry.id });
		if (sentence) query.set('sentence', sentence);
		if (ticked.pictures) query.set('pictures', '1');
		if (ticked.marked) query.set('marked', '1');
		try {
			const response = await fetch(`/w/${slug}/table/actions?${query}`, { cache: 'no-store' });
			if (!response.ok) throw new Error(String(response.status));
			const answer = (await response.json()) as Offer;
			if (mine !== asked) return;
			offer = answer;
			reading = false;
		} catch {
			if (mine === asked) failed = t.offline;
		}
	}

	$effect(() => {
		void ask({ pictures, marked });
	});

	const held = $derived(
		offer ? words.things({ pictures: pictures ? 0 : offer.pictures, names: offer.names }) : ''
	);
	const ready = $derived(
		!!offer && !reading && !offline && !busy && !(sentence && !offer.sentences && !offer.give)
	);
	/** Which of the entry's marked sentences this one is. */
	const at = $derived(
		sentence ? secretSpans(entry.body).findIndex((span) => sameWords(span.text, sentence)) : -1
	);
	const universe = $derived({ slug, name: (page.data.universeName as string) ?? '' });

	async function confirm() {
		if (!ready) return;
		busy = true;
		failed = null;
		const refused = await onconfirm({
			pictures,
			marked,
			asked: offer!.asked,
			...(offer!.give && { secret: offer!.give.asked })
		});
		busy = false;
		// The words may have changed: the card shows them as they are now.
		if (refused) {
			await ask({ pictures, marked });
			failed = refused;
		}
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
	{#if offer?.give}
		<p class="text-body font-semibold text-ink">{words.wasSecret}</p>
		<p class="font-serif text-prose whitespace-pre-line text-ink" data-give>
			{offer.give.text.startsWith('|') ? offer.give.text : plainWords(offer.give.text)}
		</p>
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
		</div>
	{:else if offer?.secret}
		<p class="font-serif text-prose text-ink">{sentence}</p>
		<p class="text-body text-ink-2" data-secret>{words.secretHow}</p>
		<div class="flex flex-wrap items-center gap-2">
			<!-- A sentence written as a secret is marked on the entry, and the address goes to it. -->
			<Button
				href={resolve(`w/${slug}/e/${entry.slug}${at < 0 ? '' : `#secret-${at}`}`)}
				variant="secondary"
				class="min-h-12"
				data-open-secret
			>
				{words.openSentence}
			</Button>
			<Button type="button" variant="ghost" class="min-h-12" onclick={oncancel} data-cancel>
				{m.desk.peek.close}
			</Button>
		</div>
	{:else}
		<p class="text-body font-semibold text-ink">
			{entry.players === 'part' && !sentence ? who.confirmRevealRest(entry.name) : t.lead}
		</p>
		<!-- Their page, as the wiki will draw it; nothing in it is pressed from here. -->
		<div
			class="max-h-[40dvh] overflow-y-auto rounded-lg border-[1.5px] border-edge bg-paper px-5 py-4"
			data-players-page
		>
			<p class="mb-2 text-meta font-semibold text-muted">{t.page}</p>
			{#if !offer}
				<p class="text-body text-muted" role="status">{t.loading}</p>
			{:else if offer.page}
				<div inert>
					<PublicEntryView
						{universe}
						view={offer.page}
						{locale}
						mediaUrl={(id) => `/w/${slug}/e/${entry.slug}/media/${id}`}
					>
						{#snippet heading()}
							<h3 class="mb-3 font-display text-page-title break-words text-ink">
								{offer!.page!.entity.name}
							</h3>
						{/snippet}
					</PublicEntryView>
				</div>
			{:else}
				<p class="text-body text-ink-2">{t.nameOnly}</p>
			{/if}
		</div>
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
	{/if}
</div>
