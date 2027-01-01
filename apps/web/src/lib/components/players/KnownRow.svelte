<script lang="ts">
	/** One entry the players know, in a list or among the search's answers. A name they have only
	 * heard says so in place of a line about it. */
	import { resolve } from '$app/paths';
	import KindCover from '#lib/components/players/KindCover.svelte';
	import NewMark from '#lib/components/players/NewMark.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getNewSince } from '#lib/players/new-since.ts';
	import type { KnownItem } from '#lib/server/players-known.ts';

	let { item, universeSlug, locale }: { item: KnownItem; universeSlug: string; locale: Locale } =
		$props();
	let t = $derived(messages(locale).players);
	const isNew = getNewSince();
</script>

<li>
	<a
		href={resolve(`p/${universeSlug}/${item.slug}`)}
		class="flex min-h-16 items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-panel-2"
	>
		<KindCover
			src={item.coverId ? resolve(`p/${universeSlug}/media/${item.coverId}`) + '?size=thumb' : null}
			kind={item.kind}
		/>
		<span class="min-w-0 flex-1">
			<span
				class={[
					'block font-serif text-title font-semibold break-words',
					item.status === 'gap' ? 'text-ink-2' : 'text-ink'
				]}
			>
				{item.name}
			</span>
			{#if item.status === 'gap'}
				<span class="block text-meta text-muted">{t.nameOnly}</span>
			{:else if item.line}
				<span class="block truncate text-meta text-muted">{item.line}</span>
			{/if}
		</span>
		{#if isNew(item.at)}
			<NewMark word={t.isNew} />
		{/if}
	</a>
</li>
