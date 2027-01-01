<script lang="ts">
	/**
	 * LOR-1796: an entry opened from the table, for a screen the players may see. It reads like
	 * the entry page's text, built from what the server let through; one press of "Show secrets"
	 * asks for the rest, for this entry and no other, and nothing remembers it.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import PenLineIcon from '@lucide/svelte/icons/pen-line';
	import EntryProse from '#lib/components/entry/EntryProse.svelte';
	import EntryCover from '#lib/components/media/EntryCover.svelte';
	import EntryProseWithSecrets from '#lib/components/players/EntryProseWithSecrets.svelte';
	import KnowledgeLine from '#lib/components/table/KnowledgeLine.svelte';
	import OnlyYou from '#lib/components/table/OnlyYou.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { tableEntryPath } from '#lib/table-view.ts';
	import type { TableEntry, TableEntrySecrets } from './types';

	let {
		entry,
		universeSlug,
		universeName,
		locale
	}: { entry: TableEntry; universeSlug: string; universeName: string; locale: Locale } = $props();

	const t = $derived(messages(locale).table.entryView);
	const kindWord = $derived(messages(locale).proposals.diffCard.entityTypeLabel);
	const kinds = getKindCatalogue();
	const coverKind = $derived(kinds().root(entry.type));

	let secrets = $state<TableEntrySecrets | null>(null);
	let loading = $state(false);
	let failed = $state(false);

	async function show() {
		loading = true;
		failed = false;
		try {
			const response = await fetch(resolve(`${tableEntryPath(universeSlug, entry.slug)}/secrets`));
			if (response.ok) secrets = (await response.json()) as TableEntrySecrets;
			else failed = true;
		} catch {
			failed = true;
		} finally {
			loading = false;
		}
	}
</script>

<svelte:head><title>{tabTitle(entry.name, universeName)}</title></svelte:head>

<Page width="working" title={entry.name}>
	{#snippet actions()}
		<Button href={resolve(`w/${universeSlug}/table`)} variant="secondary" class="h-11">
			<ArrowLeftIcon aria-hidden="true" />
			{t.back}
		</Button>
	{/snippet}

	<article class="max-w-measure">
		{#if entry.coverId}
			<EntryCover
				src={resolve(`w/${universeSlug}/e/${entry.slug}/media/${entry.coverId}`)}
				alt={entry.name}
				entityType={coverKind}
			/>
		{/if}
		<div class="mb-4 flex flex-wrap items-center gap-2 text-meta text-muted">
			<KindSymbol kind={coverKind} size="sm" />
			<span class="font-semibold text-ink-2">{kinds().label(entry.type, kindWord)}</span>
			{#if entry.onlyYou}
				<OnlyYou {locale} />
			{/if}
		</div>

		<!-- The same line and button on every entry: what a screen in front of the players shows
		     must not tell which entries keep something. -->
		<div class="mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-panel px-4 py-3">
			<p class="text-body text-ink-2" role="status">
				{#if !secrets}
					{t.closed}
				{:else if secrets.hidden === 0}
					{t.nothing}
				{:else}
					{t.shown(secrets.hidden)}
				{/if}
			</p>
			{#if secrets}
				<Button type="button" variant="secondary" class="h-11" onclick={() => (secrets = null)}>
					<EyeOffIcon aria-hidden="true" />
					{t.hide}
				</Button>
			{:else}
				<Button type="button" variant="secondary" class="h-11" busy={loading} onclick={show}>
					<EyeIcon aria-hidden="true" />
					{t.show}
				</Button>
			{/if}
		</div>
		{#if failed}
			<Notice tone="danger" class="mb-4" role="alert">{t.failed}</Notice>
		{/if}

		{#if secrets}
			<EntryProseWithSecrets
				body={secrets.body}
				{universeSlug}
				mentionTargets={secrets.mentionTargets}
				surface="table"
				{locale}
				language={entry.language}
				showViewControl={false}
				entrySlug={entry.slug}
			/>
		{:else}
			<EntryProse
				body={entry.body}
				{universeSlug}
				mentionTargets={entry.mentionTargets}
				surface="table"
				{locale}
			/>
		{/if}

		{#if entry.links.length > 0}
			<ul class="mt-6 flex flex-col rounded-surface bg-panel px-5 py-3" aria-label={t.linksLabel}>
				{#each entry.links as line, index (index)}
					<KnowledgeLine {line} {universeSlug} {locale} />
				{/each}
			</ul>
		{/if}
		{#if secrets && secrets.links.length > 0}
			<section class="mt-6 rounded-surface bg-panel p-5">
				<h2 class="text-body font-semibold text-ink">{t.hiddenLinks}</h2>
				<ul class="flex flex-col">
					{#each secrets.links as line, index (index)}
						<KnowledgeLine {line} {universeSlug} {locale} />
					{/each}
				</ul>
			</section>
		{/if}
		<!-- Writing needs the whole text, so it leaves the table view, and says so. -->
		<p class="mt-8">
			<Button
				href={`${resolve(`w/${universeSlug}/e/${entry.slug}`)}?write`}
				variant="ghost"
				class="h-11"
			>
				<PenLineIcon aria-hidden="true" />
				{t.edit}
			</Button>
		</p>
	</article>
</Page>
