<!--
	Beside the room: what the Loremaster drafted, the place, what is still hidden around here, what
	it is linked to and the rules pages, with the turns above them all while a fight runs.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import NpcDraft from '#lib/components/table/NpcDraft.svelte';
	import PreparedCharacter from '#lib/components/table/PreparedCharacter.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import type { Evening } from '#lib/desk/evening.ts';
	import {
		hiddenSentences,
		neighbours,
		type IndexedEntry,
		type WorldIndex
	} from '#lib/desk/world.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { TableDraft } from '#lib/components/table/types.ts';
	import Avatar from './Avatar.svelte';
	import { lineOf } from './words.ts';

	let {
		slug,
		index,
		evening,
		safe,
		locale,
		scene,
		drafts,
		prepared,
		onopen,
		onrules,
		onreveal,
		onturn,
		onendturns,
		onplace,
		asking
	}: {
		slug: string;
		index: WorldIndex;
		evening: Evening;
		safe: boolean;
		locale: Locale;
		scene: { id: string; title: string; excerpt: string; workSlug: string } | null;
		drafts: TableDraft[];
		prepared: boolean;
		onopen: (id: string) => void;
		onrules: (id: string) => void;
		onreveal: (id: string, sentence: string) => void;
		onturn: () => void;
		onendturns: () => void;
		onplace: () => void;
		/** The room itself is asking where the party is. */
		asking: boolean;
	} = $props();

	const t = $derived(messages(locale).desk.side);
	const place = $derived(evening.placeId ? index.byId.get(evening.placeId) : undefined);
	const cover = $derived(!!place?.coverId && !place.onlyYou && (!safe || place.players !== 'none'));
	const here = $derived([...(place ? [place.id] : []), ...evening.present]);
	const hidden = $derived(
		safe
			? []
			: here.flatMap((id) => {
					const entry = index.byId.get(id);
					return entry ? hiddenSentences(entry).map((sentence) => ({ entry, sentence })) : [];
				})
	);
	const linked = $derived.by(() => {
		// Gathered and returned, never state.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const found = new Map<string, IndexedEntry>();
		for (const id of here) {
			for (const other of neighbours(index, id)) {
				if (here.includes(other.id) || other.kind === 'session' || other.onlyYou) continue;
				if (safe && other.players === 'none') continue;
				found.set(other.id, other);
			}
		}
		return [...found.values()].slice(0, 6);
	});
	let showHidden = $state(false);
</script>

<div class="flex min-w-0 flex-col gap-3">
	{#if evening.turns}
		<section class="rounded-surface bg-panel p-4" aria-labelledby="desk-turns">
			<div class="mb-2 flex items-center justify-between gap-2">
				<h2 id="desk-turns" class="font-display text-head text-ink">{t.turns}</h2>
				<Button type="button" variant="ghost" class="min-h-11" onclick={onendturns}>
					{t.endTurns}
				</Button>
			</div>
			<ol class="flex flex-col gap-1">
				{#each evening.turns.order as one, i (i)}
					<li
						aria-current={i === evening.turns.at ? 'true' : undefined}
						class={[
							'flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 text-title font-semibold transition-colors duration-change',
							i === evening.turns.at
								? 'animate-in bg-primary text-primary-foreground ease-arrive slide-in-from-top-3'
								: 'text-ink'
						]}
					>
						{#if !one.name}
							<!-- A fighter the players have not been told of, on a covered screen. -->
							<span class="h-4 w-28 rounded-sm bg-panel-2" aria-hidden="true"></span>
						{:else}
							<span class="min-w-0 break-words">{one.name}</span>
						{/if}
						<span class="tabular-nums">{one.score ?? ''}</span>
					</li>
				{/each}
			</ol>
			<Button type="button" class="mt-3 min-h-12 w-full" onclick={onturn}>{t.next}</Button>
		</section>
	{/if}

	<!-- Asked for a moment ago: first, not below the fold. -->
	{#if !safe && (drafts.length || prepared)}
		<section class="rounded-surface bg-panel p-5" aria-live="polite">
			<h2 class="mb-2 font-display text-head text-ink">{t.fromLore}</h2>
			{#if prepared && place}
				<PreparedCharacter place={place.name} universeSlug={slug} {locale} />
			{/if}
			{#each drafts as arrival (arrival.key)}
				<div class="mt-2">
					<NpcDraft
						draft={arrival.draft}
						scaffold={arrival.scaffold}
						universeSlug={slug}
						{locale}
					/>
				</div>
			{/each}
		</section>
	{/if}

	<!-- With no line and no picture the header has already said all there is of it. -->
	{#if place && (cover || lineOf(place, safe))}
		<section class="rounded-surface bg-panel p-3.5" aria-label={place.name}>
			{#if cover}
				<Avatar {slug} entry={place} {safe} class="mb-3 hidden h-36 w-full rounded-lg lg:block" />
			{/if}
			<button type="button" class="block w-full px-1.5 text-left" onclick={() => onopen(place.id)}>
				<span class="line-clamp-4 text-prose text-ink">{lineOf(place, safe) || place.name}</span>
			</button>
		</section>
	{:else if !place && !asking}
		<section class="rounded-surface bg-panel p-5">
			<h2 class="font-display text-head text-ink">{t.noPlace}</h2>
			<Button type="button" class="mt-3 min-h-12" onclick={onplace}>{t.choosePlace}</Button>
		</section>
	{/if}

	{#if scene && !safe}
		<section class="rounded-surface bg-panel p-5" aria-labelledby="desk-scene">
			<h2 id="desk-scene" class="text-meta font-semibold text-muted">{t.scene}</h2>
			<a
				class="inline-flex min-h-11 items-center font-display text-title text-ink underline-offset-4 hover:underline"
				href={resolve(`w/${slug}/works/${scene.workSlug}/${scene.id}`)}
			>
				{scene.title}
			</a>
			{#if scene.excerpt}<p class="line-clamp-3 text-body text-ink-2">{scene.excerpt}</p>{/if}
		</section>
	{/if}

	{#if !safe}
		<section class="rounded-surface bg-panel px-5 py-2">
			<button
				type="button"
				class="flex min-h-12 w-full items-center gap-2 text-left"
				aria-expanded={showHidden}
				onclick={() => (showHidden = !showHidden)}
			>
				<h2 class="font-display text-head text-ink">{t.stillHidden}</h2>
				<span class="ml-auto text-title text-muted tabular-nums">{hidden.length}</span>
				<ChevronDownIcon
					class={[
						'size-5 text-muted transition-transform duration-change',
						showHidden && 'rotate-180'
					]}
					aria-hidden="true"
				/>
			</button>
			{#if showHidden}
				<ul class="animate-in pb-2 duration-change fade-in-0">
					{#each hidden as one, i (i)}
						<li>
							<button
								type="button"
								class="w-full rounded-md py-2 text-left hover:bg-control"
								onclick={() => onreveal(one.entry.id, one.sentence)}
							>
								<span class="block text-prose text-ink">{one.sentence}</span>
								<span class="text-meta text-muted">{one.entry.name}</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}

	{#if linked.length}
		<section class="rounded-surface bg-panel p-5" aria-labelledby="desk-linked">
			<h2 id="desk-linked" class="mb-2 font-display text-head text-ink">{t.linked}</h2>
			<ul class="flex flex-wrap gap-2">
				{#each linked as entry (entry.id)}
					<li>
						<Button
							type="button"
							variant="secondary"
							class="min-h-11 gap-2 pl-2"
							onclick={() => onopen(entry.id)}
						>
							<Avatar {slug} {entry} {safe} symbol="sm" class="size-8 rounded-md" />
							{safe ? entry.playersName : entry.name}
						</Button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if index.world.rules.length}
		<section class="rounded-surface bg-panel p-5" aria-labelledby="desk-rules">
			<h2 id="desk-rules" class="mb-2 font-display text-head text-ink">{t.rules}</h2>
			<ul class="flex flex-wrap gap-2">
				{#each index.world.rules.slice(0, 6) as page (page.id)}
					<li>
						<Button
							type="button"
							variant="secondary"
							class="min-h-11 gap-2"
							onclick={() => onrules(page.id)}
						>
							<BookOpenIcon class="size-4" aria-hidden="true" />
							{page.title}
						</Button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</div>
