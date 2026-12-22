<script module lang="ts">
	/** B4 = B, facts on demand: Facts closed. The other three closed with it, so the
	 * column opens at the length of one section rather than five, and Relations open
	 * because B3 = A put relations in the margin as the thing a GM reads beside the
	 * prose. Exported because the entry page owns the state. */
	export const DEFAULT_SECTIONS_OPEN = {
		relations: true,
		facts: false,
		images: false,
		history: false,
		audit: false
	};
</script>

<script lang="ts">
	/**
	 * B1 = C's right column, as O2 (#284) rebuilt it: five collapsible sections stacked,
	 * each carrying its own count in its header, instead of the five-label tab strip this
	 * component used to draw.
	 *
	 * The strip was 256px wide with five `flex-1` labels, no `min-w-0` and no overflow
	 * handling, so the row was wider than its own column and the last label hung off the
	 * edge: invisible in English, where "Audit" is short, and total in Italian, where
	 * "Verifica" never appeared at all. The fix is not `truncate`, which would leave the
	 * layout depending on how long a translated word happens to be and would clip again
	 * under the next locale or font stack. It is that there is no strip left to clip.
	 *
	 * Native `<details>`/`<summary>`, not a JS disclosure: the sections open and close with
	 * no script at all, and each one carries a real id, so a section is linkable in a way a
	 * tab never was.
	 *
	 * B4 is what sets the defaults: Relations open, Facts closed, "on demand" being the
	 * decision for facts specifically. C9 = B (#55) keeps Audit as the fifth section, still
	 * reading the same flag list the title's `AuditFlagBadge` counts rather than a second
	 * copy of the data; `open` is bindable so that badge can open this section from the
	 * title row.
	 *
	 * Round fourteen S5 (#410): the entry's cover sits at the top. `cover` and `coverUrl`
	 * carry the page's own `coverSlot()`/`resolve()` answers rather than being re-derived
	 * here, so the gate (`canWrite`) still lives in exactly one place.
	 *
	 * LOR-1594: this is the lower part of the entry's pane, mounted once: beside the text from
	 * `lg` up and under it on a narrower screen, where the cover is the band above the title instead. It
	 * also holds the entry's other names and what the players know, with the way to see the
	 * entry as they do.
	 */
	import { resolve } from '$app/paths';
	import { refreshAll } from '$app/navigation';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';
	import type { RelationView } from '@canonry/db';
	import type { AuthorKind, EntityVisibility, ShippedEntityKind } from '@canonry/db/schema';
	import RelationsPanel from './RelationsPanel.svelte';
	import FactsPanel, { type FactRow } from './FactsPanel.svelte';
	import EntryMediaPanel from '../media/EntryMediaPanel.svelte';
	import AuditFlagsPanel from '../audit/AuditFlagsPanel.svelte';
	import type { FlagView } from '../audit/flag-view.js';
	import EntryCover from '../media/EntryCover.svelte';
	import EntryCoverPlaceholder from '../media/EntryCoverPlaceholder.svelte';
	import MediaGallery, { type MediaGalleryData } from '../media/MediaGallery.svelte';
	import MentionPreview from './MentionPreview.svelte';
	import EntryVisibilityControl from './EntryVisibilityControl.svelte';
	import AliasEditor from './AliasEditor.svelte';
	import type { EntityAlias } from '@canonry/lang';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';
	import ImageUpIcon from '@lucide/svelte/icons/image-up';
	import ImageOffIcon from '@lucide/svelte/icons/image-off';

	type ModelSummary = { provider: string; modelId: string } | null;
	interface MediaAssetView {
		id: string;
		mimeType: string;
		generated: boolean;
		gmOnly: boolean;
		credits: number;
		createdAt: string | Date;
	}
	interface MediaSectionData {
		entitySlug: string;
		entityName: string;
		entityType: ShippedEntityKind;
		aiEnabled: boolean;
		/** Issue #408, decision S3: threaded straight through to `EntryMediaPanel.svelte`,
		 * which threads it to `MediaGallery.svelte` - the actual generate-control gating
		 * lives there. */
		hasImageStyle: boolean;
		canWrite: boolean;
		assets: MediaAssetView[];
		coverAssetId: string | null;
		styleModifier: string | null;
		entityImagePromptModifier: string | null;
		portraitPrice: number;
		variantsPrice: number;
		portraitModel: ModelSummary;
		variantsModel: ModelSummary;
	}

	export type SectionId = 'relations' | 'facts' | 'images' | 'history' | 'audit';
	export type SectionOpenState = Record<SectionId, boolean>;

	let {
		universeSlug,
		aliases,
		canWrite,
		onPlayersView,
		relations,
		facts,
		history,
		activeFactId,
		onFactToggle,
		media,
		cover,
		coverUrl,
		audit,
		revealedIn,
		entityId,
		visibility,
		canChangeVisibility = false,
		locale,
		sessions = [],
		open = $bindable({ ...DEFAULT_SECTIONS_OPEN })

		/** Round fourteen S5 (#410): `coverSlot()`'s own answer, resolved once by the
		 * caller so this component's `canWrite` gate cannot drift from `media`'s. */
		/** Issue #530 (round eighteen, GM half): the entry page's own `revealedIn` -
		 * `latestEntityRevelation`'s answer, passed straight through. `null` for an
		 * entity nothing has confirmed an 'entity' revelation for yet. */
	}: {
		universeSlug: string;
		aliases: EntityAlias[];
		/** Whether this reader may change the entry (not a viewer). */
		canWrite: boolean;
		onPlayersView: () => void;
		relations: RelationView[];
		facts: FactRow[];
		/** How many versions the entry has and the last of them; the history view has the rest. */
		history: {
			count: number;
			last: { at: Date; authorKind: AuthorKind; authorName: string | null } | undefined;
		};
		activeFactId: string | null;
		onFactToggle: (fact: FactRow) => void;
		media: MediaSectionData;
		cover: 'band' | 'placeholder' | 'none';
		coverUrl: string | null;
		audit: FlagView[];
		revealedIn: {
			confirmedAt: string | Date;
			sessionName: string | null;
			/** Only some of its sentences were revealed (LOR-1601). */
			partial: boolean;
		} | null;
		entityId: string;
		visibility: EntityVisibility;
		canChangeVisibility?: boolean;
		locale: Locale;
		/** LOR-1234: the universe's sessions, which the relations panel's interval form offers. */
		sessions?: { ordinal: number; name: string }[];
		open?: SectionOpenState;
	} = $props();
	let t = $derived(messages(locale));

	// Issue #530: `confirmedAt` crosses the server/client boundary as a
	// `Date` (SvelteKit's devalue), but this component takes `string | Date` so a caller
	// serializing through a plain fetch stays valid too.
	function asDate(value: string | Date): Date {
		return typeof value === 'string' ? new Date(value) : value;
	}
	let revealedInLabel = $derived(
		revealedIn
			? (revealedIn.partial ? t.entry.sections.revealedInPart : t.entry.sections.revealedIn)(
					revealedIn.sessionName ?? t.universe.players.sessionUnknown,
					dateFormat(locale, { dateStyle: 'medium' }).format(asDate(revealedIn.confirmedAt))
				)
			: t.entry.sections.notRevealed
	);

	let sections = $derived<{ id: SectionId; label: string; count: number }[]>([
		// A derived relationship is listed but is not one the GM wrote: the count is theirs (LOR-1236).
		{
			id: 'relations',
			label: t.entry.sections.relations,
			count: relations.filter((relation) => !relation.derived).length
		},
		{ id: 'facts', label: t.entry.sections.facts, count: facts.length },
		{ id: 'images', label: t.entry.sections.images, count: media.assets.length },
		{ id: 'history', label: t.entry.sections.history, count: history.count },
		{ id: 'audit', label: t.entry.sections.audit, count: audit.length }
	]);

	// U5 (round sixteen, #453): this aside is now `MentionPreview.svelte`'s `container`
	// for the relation links `RelationsPanel` renders below, the same contract
	// `Sidebar.svelte`'s own `container` carries for its Recents list (#429/T2) - one
	// listener on the aside, delegated, `position: relative` on it (see `<aside>` below)
	// so the card can position itself against it.
	let container = $state<HTMLElement | null>(null);

	// U6 (round sixteen, #453): a cover already set gets replace and remove where it
	// stands - Replace opens the same `MediaGallery` `EntryCoverPlaceholder` opens for
	// the unset case (full mode, "use as cover" among its five actions), Remove posts the
	// same `{ mediaAssetId: null }` that gallery's own "Remove as cover" button already
	// sends. Neither is a new write path; both go through `media/cover`, the one place
	// `entity.cover_asset_id` ever changes (that route's own doc comment).
	let coverGalleryOpen = $state(false);
	let removingCover = $state(false);
	let coverError = $state<string | null>(null);
	let coverGalleryData = $derived<MediaGalleryData>({ universeSlug, ...media });
	let mediaBase = $derived(resolve(`w/${universeSlug}/e/${media.entitySlug}/media`));

	async function removeCover(): Promise<void> {
		coverError = null;
		removingCover = true;
		try {
			const res = await fetch(`${mediaBase}/cover`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ mediaAssetId: null })
			});
			if (!res.ok) {
				const text = await res.text();
				throw new Error(text || t.entry.media.cover.genericCoverFailedWithStatus(res.status));
			}
			await refreshAll();
		} catch (err) {
			coverError = err instanceof Error ? err.message : t.entry.media.cover.genericCoverFailed;
		} finally {
			removingCover = false;
		}
	}
</script>

<!-- U5 (round sixteen, #453): no scroll of its own, the page keeps the only scrollbar. -->
<div
	bind:this={container}
	class="relative w-full overflow-hidden rounded-lg border border-line bg-panel-2"
	aria-label={t.entry.sections.ariaLabel}
	role="group"
>
	<!-- Round fourteen S5 (#410): the cover, above Relations, at the aside's own width and
		its natural height for the ratio. `border-b` matches the rhythm the sections below
		already use, so the cover reads as this column's own first item rather than a
		second thing bolted above it.

		U6 (round sixteen, #453): a cover already set gets replace and remove where it
		stands, on hover and on focus, in the icon-button-plus-tooltip shape
		`FormattingToolbar.svelte` established for Q4. A plain CSS `group-hover`/
		`group-focus-within` reveal is enough here, unlike `ImageWidthControl.svelte`'s own
		pointer/focus delegation: that control sits over an image `{@html}` put in the DOM,
		with no Svelte node to bind to, while this cover is ordinary Svelte markup this
		component already owns. Replace opens the same `MediaGallery` the placeholder below
		opens (full mode, "use as cover" one action among its five); Remove posts the exact
		body that gallery's own "Remove as cover" button already sends, directly, since
		there is nothing to pick for an unset. Neither is a new write path (see
		`removeCover` above). Gated on `media.canWrite`: `coverSlot` returns `'band'` for a
		reader too - seeing a published cover is not gated, only changing it is, so this
		overlay is the one thing here that has to ask again rather than inherit the branch. -->
	{#if cover === 'band' && coverUrl}
		<div class="border-b border-line p-4 max-lg:hidden">
			<div class="cover-actions relative">
				<EntryCover
					src={coverUrl}
					alt={media.entityName}
					entityType={media.entityType}
					variant="aside"
				/>
				{#if media.canWrite}
					<Tooltip.Provider delayDuration={400}>
						<div class="cover-actions-overlay absolute top-2 right-2 flex gap-1 transition-opacity">
							<Tooltip.Root>
								<Tooltip.Trigger onclick={() => (coverGalleryOpen = true)}>
									{#snippet child({ props })}
										<Button
											{...props}
											type="button"
											variant="secondary"
											size="icon"
											class="size-8 bg-panel"
											aria-label={t.entry.media.cover.replaceLabel}
										>
											<ImageUpIcon aria-hidden="true" />
										</Button>
									{/snippet}
								</Tooltip.Trigger>
								<Tooltip.Content>{t.entry.media.cover.replaceLabel}</Tooltip.Content>
							</Tooltip.Root>
							<Tooltip.Root>
								<Tooltip.Trigger onclick={() => void removeCover()}>
									{#snippet child({ props })}
										<Button
											{...props}
											type="button"
											variant="secondary"
											size="icon"
											class="size-8 bg-panel"
											disabled={removingCover}
											aria-label={t.entry.media.cover.removeLabel}
										>
											<ImageOffIcon aria-hidden="true" />
										</Button>
									{/snippet}
								</Tooltip.Trigger>
								<Tooltip.Content>{t.entry.media.cover.removeLabel}</Tooltip.Content>
							</Tooltip.Root>
						</div>
					</Tooltip.Provider>
				{/if}
			</div>
			{#if coverError}
				<p class="mt-2 text-meta text-danger">{coverError}</p>
			{/if}
		</div>

		<MediaGallery bind:open={coverGalleryOpen} data={coverGalleryData} {locale} />
	{:else if cover === 'placeholder'}
		<div class="border-b border-line p-4 max-lg:hidden">
			<EntryCoverPlaceholder {universeSlug} {...media} {locale} variant="aside" />
		</div>
	{/if}

	<div class="border-b border-line p-4">
		<h2 class="mb-1 text-meta font-semibold text-ink">{t.entry.page.otherNames}</h2>
		<AliasEditor {aliases} {canWrite} {locale} />
	</div>

	<!-- Issue #530 (round eighteen, GM half): the entry's own "learned in" line, and the way to
		see the entry as the players do. -->
	<div class="border-b border-line p-4">
		<h2 class="mb-1 text-meta font-semibold text-ink">{t.entry.page.players}</h2>
		<p class="mb-1 text-body text-ink-2">{revealedInLabel}</p>
		{#if canChangeVisibility && visibility !== 'gm_only'}
			<p class="mb-2 text-body">
				<InlineLink href={resolve(`w/${universeSlug}/players/reveal/${media.entitySlug}`)}>
					{t.reveal.choose}
				</InlineLink>
			</p>
		{/if}
		<div class="mb-3">
			<EntryVisibilityControl
				{universeSlug}
				{entityId}
				{visibility}
				revealed={revealedIn !== null}
				canChange={canChangeVisibility}
				{locale}
			/>
		</div>
		<Button type="button" variant="secondary" size="sm" onclick={onPlayersView}>
			<EyeIcon aria-hidden="true" />
			{t.entry.page.seeAsPlayers}
		</Button>
	</div>

	{#each sections as section (section.id)}
		<details
			id={`entry-detail-${section.id}`}
			class="border-b border-line last:border-b-0"
			bind:open={open[section.id]}
		>
			<summary
				class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-meta font-medium text-ink hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden"
			>
				<span
					class="text-meta text-muted transition-transform"
					class:rotate-90={open[section.id]}
					aria-hidden="true"
				>
					&#9656;
				</span>
				<span>{section.label}</span>
				<span class="ml-auto font-mono text-meta text-muted">{section.count}</span>
			</summary>
			<div class="px-4 pb-4">
				{#if section.id === 'relations'}
					<RelationsPanel {relations} {universeSlug} {locale} {sessions} {canWrite} />
				{:else if section.id === 'facts'}
					<FactsPanel {universeSlug} {facts} {activeFactId} onToggle={onFactToggle} {locale} />
				{:else if section.id === 'images'}
					<EntryMediaPanel
						{universeSlug}
						aiEnabled={media.aiEnabled}
						hasImageStyle={media.hasImageStyle}
						entitySlug={media.entitySlug}
						entityName={media.entityName}
						entityType={media.entityType}
						canWrite={media.canWrite}
						assets={media.assets}
						coverAssetId={media.coverAssetId}
						styleModifier={media.styleModifier}
						entityImagePromptModifier={media.entityImagePromptModifier}
						portraitPrice={media.portraitPrice}
						variantsPrice={media.variantsPrice}
						portraitModel={media.portraitModel}
						variantsModel={media.variantsModel}
						{locale}
					/>
				{:else if section.id === 'history'}
					{#if history.last}
						<p class="mb-1 text-body text-ink-2">
							{t.entry.history.summary(
								history.count,
								history.last.authorName,
								dateFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(
									history.last.at
								)
							)}
						</p>
						<InlineLink href={resolve(`w/${universeSlug}/e/${media.entitySlug}/history`)}>
							{t.entry.history.open}
						</InlineLink>
					{:else}
						<EmptyState
							kind="derived"
							message={t.entry.history.empty}
							explanation={t.entry.history.explanation}
						/>
					{/if}
				{:else}
					<AuditFlagsPanel flags={audit} {universeSlug} {locale} canDecide={canWrite} />
				{/if}
			</div>
		</details>
	{/each}

	<!-- U5 (round sixteen, #453): the relation links `RelationsPanel` renders above carry
		`data-entry-slug` now, the same marker #442/#429 wired the sidebar's Recents off
		of, and this is that mount for this column - one instance per aside, delegated off
		`container` (bound above), not one per link. -->

	<MentionPreview {container} {universeSlug} surface="gm" {locale} />
</div>

<style>
	/* U6 (round sixteen, #453): plain scoped CSS rather than Tailwind's `group-hover`/
		`group-focus-within` variants - this is the first call site in the app to reach for
		either, and relying on component-scoped CSS here needs no utility-class discovery
		to have already run for a combination nothing else in the codebase uses yet. The
		rule is exactly what the two variants would have expressed: the overlay stays
		invisible until the pointer or the keyboard reaches the cover or one of its own
		buttons. */
	.cover-actions-overlay {
		opacity: 0;
	}
	.cover-actions:hover > .cover-actions-overlay,
	.cover-actions:focus-within > .cover-actions-overlay {
		opacity: 1;
	}
</style>
