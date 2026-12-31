<script lang="ts">
	/**
	 * An entry as its players read it: everything under the title of `/p/<universe>/<entry>`.
	 * That route and the GM's "Players view" of the entry draw this from the same loader
	 * (`loadPublicEntryPage`), so the two cannot differ (LOR-1581).
	 *
	 * Issue #127: two independent languages meet here, and they must never touch each other.
	 * `t` is chrome, in the reader's `locale`. `view.entity.language`, the article's `lang`, is
	 * the entry's own, detected from the exact player-visible body, and `null` (no attribute)
	 * when that detector is not confident. A `gap` entity carries no `language` at all.
	 */
	import { resolve } from '$app/paths';
	import type { Snippet } from 'svelte';
	import EntryProse from '#lib/components/entry/EntryProse.svelte';
	import EntryCover from '#lib/components/media/EntryCover.svelte';
	import GapNotice from '#lib/components/players/GapNotice.svelte';
	import PublicFactsList from '#lib/components/players/PublicFactsList.svelte';
	import PublicImages from '#lib/components/players/PublicImages.svelte';
	import PublicRelationsList from '#lib/components/players/PublicRelationsList.svelte';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { PublicEntryPage } from '#lib/server/players.ts';

	let {
		universe,
		view,
		locale,
		mediaUrl,
		heading
	}: {
		universe: { slug: string; name: string };
		view: PublicEntryPage;
		locale: Locale;
		/** Where a picture is served from, when it is not the players' own route: the GM's preview
		 * of a reveal shows pictures the route does not serve yet (LOR-1601). */
		mediaUrl?: (id: string) => string;
		/** The page's title, under the way back. The GM's view of an entry already has its own. */
		heading?: Snippet;
	} = $props();
	let t = $derived(messages(locale));
	let urlOf = $derived(mediaUrl ?? ((id: string) => resolve(`p/${universe.slug}/media/${id}`)));

	// O2 (#284): guardrail 6 has no exception for images, and none is made here.
	// `coverImageId` is already the entity's cover narrowed to the published pictures this
	// page may show (`publicEntityBySlug`), so a cover the GM set but never published is
	// null and this page draws no band at all - the same nothing an entry with no cover
	// draws. A `gap` entity carries no images at all, so nothing about an undiscovered
	// entry leaks through a picture either.
	let coverImageId = $derived(view.entity.status === 'full' ? view.entity.coverImageId : null);
	let coverUrl = $derived(coverImageId ? urlOf(coverImageId) : null);

	// The cover is one of `images`, so without this it would be drawn twice on one page:
	// once as the band and again in the gallery below. On the GM's own page it does appear
	// in both, because there the grid is where a cover is chosen and it carries a "cover"
	// badge saying which one is which; here the gallery is only a gallery, and the same
	// picture twice with nothing explaining why reads as a bug. Filtered here rather than
	// inside `PublicImages`, which deliberately holds no logic of its own about what it is
	// shown.
	let galleryImages = $derived(
		view.entity.status === 'full'
			? view.entity.images.filter((image) => image.id !== coverImageId)
			: []
	);
</script>

<p class="mb-5 text-meta text-muted">
	<a class="hover:underline" href={resolve(`p/${universe.slug}`)}>{universe.name}</a>

	<span aria-hidden="true">/</span>
	{view.kind.typeLabel} <span aria-hidden="true">/</span>
	<span class="text-ink-2">{view.entity.name}</span>
</p>

{@render heading?.()}

{#if coverUrl}
	<EntryCover src={coverUrl} alt={view.entity.name} entityType={view.kind.coverKind} />
{/if}

<p class="mb-8 flex flex-wrap items-center gap-2 text-body text-muted">
	<Badge>{view.kind.typeLabel}</Badge>
	{#if view.entity.status === 'full'}
		<span>
			{t.players.revealed}{view.entity.revealedInSession
				? ` \u00b7 ${view.entity.revealedInSession}`
				: ''}
		</span>
	{:else}
		<span>{t.players.notDiscovered}</span>
	{/if}
</p>

{#if view.entity.status === 'gap'}
	<GapNotice
		name={view.entity.name}
		type={view.kind.typeLabel}
		diary={resolve(`p/${universe.slug}`)}
		{locale}
	/>
{:else}
	<article lang={view.entity.language ?? undefined}>
		<EntryProse
			body={view.entity.body}
			universeSlug={universe.slug}
			mentionTargets={view.mentionTargets}
			surface="public"
			{locale}
		/>
		<PublicFactsList facts={view.entity.facts} {locale} />
		<PublicRelationsList
			relations={view.entity.relations}
			universeSlug={universe.slug}
			entry={{ name: view.entity.name, kind: view.kind.coverKind }}
			{locale}
		/>
		<PublicImages images={galleryImages} mediaUrl={urlOf} entityName={view.entity.name} {locale} />
	</article>
{/if}
