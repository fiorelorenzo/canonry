<script lang="ts">
	import { ownSessionName } from '#lib/sessions/own-name.ts';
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
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import EntryProse from '#lib/components/entry/EntryProse.svelte';
	import EntryCover from '#lib/components/media/EntryCover.svelte';
	import GapNotice from '#lib/components/players/GapNotice.svelte';
	import type PictureViewer from '#lib/components/players/PictureViewer.svelte';
	import { tick, type Component, type ComponentProps } from 'svelte';
	import PublicFactsList from '#lib/components/players/PublicFactsList.svelte';
	import PublicImages from '#lib/components/players/PublicImages.svelte';
	import PublicRelationsList from '#lib/components/players/PublicRelationsList.svelte';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { sectionOf } from '#lib/players/sections.ts';
	import { showPicture } from '#lib/players/show-picture.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { PublicEntryPage } from '#lib/server/players.ts';

	let {
		universe,
		view,
		locale,
		mediaUrl,
		heading
	}: {
		universe: { slug: string };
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
	let section = $derived(sectionOf(view.kind.coverKind));
	// Every picture of the entry in the order the page shows them, for the full screen.
	let pictures = $derived(
		[...(coverImageId ? [coverImageId] : []), ...galleryImages.map((image) => image.id)].map(urlOf)
	);
	let viewer: PictureViewer | undefined = $state();
	// The viewer and its dialog are fetched by the first picture pressed (LOR-2282).
	let Viewer =
		$state.raw<Component<ComponentProps<typeof PictureViewer>, { open: (src: string) => void }>>();

	function show(src: string) {
		void showPicture(
			async () => {
				if (!Viewer) {
					Viewer = (await import('#lib/components/players/PictureViewer.svelte')).default;
					await tick();
				}
				return viewer!;
			},
			src,
			(url) => location.assign(url)
		);
	}

	/** A picture set inside the text opens like the others. */
	function openFromText(event: MouseEvent) {
		if (event.target instanceof HTMLImageElement) {
			show(event.target.getAttribute('src') ?? '');
		}
	}
</script>

<p class="mb-3">
	<a
		class="-ml-1 inline-flex min-h-11 items-center gap-1 text-meta text-muted hover:underline"
		href={resolve(`p/${universe.slug}${section ? `/browse/${section}` : ''}`)}
	>
		<ChevronLeftIcon aria-hidden="true" class="size-4" />
		{section ? t.players.nav[section] : t.players.nav.diary}
	</a>
</p>

{#if coverUrl}
	<button
		type="button"
		class="block w-full cursor-zoom-in"
		aria-label={t.players.picture.open(view.entity.name)}
		onclick={() => show(coverUrl)}
	>
		<EntryCover src={coverUrl} alt={view.entity.name} entityType={view.kind.coverKind} />
	</button>
{/if}

{@render heading?.()}

<p class="mb-8 flex flex-wrap items-center gap-2 text-body text-muted">
	<Badge>{view.kind.typeLabel}</Badge>
	{#if view.entity.status === 'full'}
		<span>
			{t.players.revealed}{view.entity.revealedInSession
				? ` \u00b7 ${ownSessionName(view.entity.revealedInSession, locale)}`
				: ''}
		</span>
	{/if}
</p>

{#if view.entity.status === 'gap'}
	<GapNotice diary={resolve(`p/${universe.slug}`)} {locale} />
{:else}
	<!-- A press on a picture in the text; the gallery below offers the same by keyboard. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<article lang={view.entity.language ?? undefined} onclick={openFromText}>
		<EntryProse
			body={view.entity.body}
			universeSlug={universe.slug}
			mentionTargets={view.mentionTargets}
			surface="public"
			{locale}
			cover={coverImageId}
		/>
		<PublicFactsList facts={view.entity.facts} {locale} />
		<PublicRelationsList
			relations={view.entity.relations}
			universeSlug={universe.slug}
			entry={{ name: view.entity.name, kind: view.kind.coverKind }}
			{locale}
		/>
	</article>
	<PublicImages
		images={galleryImages}
		mediaUrl={urlOf}
		entityName={view.entity.name}
		{locale}
		onopen={show}
	/>
{/if}

{#if view.sessions.length > 0}
	<section class="mt-10">
		<h2 class="mb-3 font-display text-head text-ink">{t.players.sessionsHeading}</h2>
		<ul class="grid gap-1.5">
			{#each view.sessions as session (session.slug)}
				<li class="flex min-h-11 items-center gap-3 rounded-lg bg-panel px-4 py-2 text-body">
					<KindSymbol kind="session" size="sm" />
					<InlineLink href={resolve(`p/${universe.slug}#s-${session.slug}`)}>
						{ownSessionName(session.name, locale)}
					</InlineLink>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if Viewer}
	<Viewer bind:this={viewer} {pictures} name={view.entity.name} {locale} />
{/if}
