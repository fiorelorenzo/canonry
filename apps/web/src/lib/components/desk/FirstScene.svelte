<!--
	LOR-2288: the first desk. With nowhere and nobody yet, the middle of the page asks where the
	party is and who is with them, with the world's own places and people, each one press and
	gone once used. One that is not there is typed in the field.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { firstAsked } from '#lib/desk/first-scene.ts';
	import type { IndexedEntry, WorldIndex } from '#lib/desk/world.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import Avatar from './Avatar.svelte';

	let {
		slug,
		index,
		safe,
		locale,
		where,
		present,
		recent,
		partial,
		onplace,
		onperson,
		ontype
	}: {
		slug: string;
		index: WorldIndex;
		safe: boolean;
		locale: Locale;
		/** Nowhere yet, so where is asked. */
		where: boolean;
		present: readonly string[];
		/** Places and people of the last session, the latest first. */
		recent: readonly string[];
		/** Only part of the world is read: an empty list says nothing yet. */
		partial: boolean;
		onplace: (id: string) => void;
		onperson: (id: string) => void;
		/** Puts the words in the field, for one the world has not got. */
		ontype: (words: 'go' | 'enter') => void;
	} = $props();

	const t = $derived(messages(locale).desk.first);
	const asked = $derived(firstAsked(index, { safe, present, recent }));
	/** Nobody to offer and nobody here: the line says how to bring somebody in. */
	const alone = $derived(!partial && !asked.people.length && !present.length);

	let root = $state<HTMLElement | null>(null);

	/** A chip goes once pressed: a keyboard goes on to the one that takes its place. */
	async function press(event: MouseEvent, run: () => void) {
		const chips = () => [...(root?.querySelectorAll('button') ?? [])];
		const at = chips().indexOf(event.currentTarget as HTMLButtonElement);
		run();
		if (event.detail !== 0) return;
		await tick();
		const next = chips();
		next[Math.min(at, next.length - 1)]?.focus();
	}
</script>

{#snippet chips(
	id: string,
	title: string,
	entries: IndexedEntry[],
	pick: (entry: string) => void,
	other: string,
	words: 'go' | 'enter'
)}
	<section class="flex flex-col items-center gap-3" aria-labelledby="first-{id}">
		<h2 id="first-{id}" class="font-display text-head text-ink">{title}</h2>
		<ul class="flex max-w-2xl flex-wrap justify-center gap-2">
			{#each entries as entry (entry.id)}
				<li class="max-w-full animate-in duration-change ease-arrive fade-in-0 zoom-in-95">
					<Button
						type="button"
						variant="secondary"
						class="min-h-13 max-w-full gap-2.5 pr-4 pl-1.5 text-title"
						onclick={(event: MouseEvent) => press(event, () => pick(entry.id))}
					>
						<Avatar {slug} {entry} {safe} symbol="sm" class="size-10 rounded-md" />
						<span class="truncate">{safe ? entry.playersName : entry.name}</span>
					</Button>
				</li>
			{/each}
			<li>
				<Button
					type="button"
					variant="ghost"
					class="min-h-13 gap-2 ring-2 ring-control ring-inset"
					onclick={() => ontype(words)}
				>
					<PlusIcon aria-hidden="true" class="size-5" />{other}
				</Button>
			</li>
		</ul>
	</section>
{/snippet}

<div
	bind:this={root}
	class="my-auto flex flex-col items-center gap-8 px-3 py-6 text-center"
	data-first-scene
>
	{#if where && asked.places.length}
		{@render chips('where', t.where, asked.places, onplace, t.elsewhere, 'go')}
	{/if}
	{#if asked.people.length}
		{@render chips('who', t.who, asked.people, onperson, t.someone, 'enter')}
	{:else if alone}
		<p class="max-w-measure text-prose text-muted">{t.empty}</p>
	{/if}
</div>
