<script lang="ts">
	/**
	 * LOR-2237 (LV1 to LV6, over RD9): the one page an entry is read, written and decided on.
	 * Reading comes first: the name large with the kind's shape, the text, each name in it with
	 * its token. Beside it the entry's own links as a living map as tall as the first screen,
	 * with the same links as a list under it; on a phone the map is a strip that opens the full
	 * one. Everything else is quiet, under the text. Writing happens where reading does
	 * (`?write`): the row above the text becomes the formatting bar, Save waits at the foot of
	 * the screen, and unsaved text is kept in the browser until it is saved or cancelled. After
	 * a save the map's wave says what is happening and the decisions happen beside it.
	 *
	 * The route mounts this once per entry, so nothing here has to be reset between entries.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { onMount, tick, untrack } from 'svelte';
	import LockIcon from '@lucide/svelte/icons/lock';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import MaximizeIcon from '@lucide/svelte/icons/maximize-2';
	import { mentionNames } from '@canonry/lang';
	import { enhance } from '$app/forms';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import RelationsPanel from '#lib/components/entry/RelationsPanel.svelte';
	import MentionPreview from '#lib/components/entry/MentionPreview.svelte';
	import EntryMap from '#lib/components/entry/EntryMap.svelte';
	import { neighbourhood } from '#lib/components/entry/neighbourhood.ts';
	import { COVER_POSITION } from '#lib/components/media/cover-crop.ts';
	import { page } from '$app/state';
	import { matchesShortcut, formatShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { stripMentionSyntax, type FactSpan } from '#lib/markdown.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
	import ModelRunning from '#lib/components/copilot/ModelRunning.svelte';
	import EntryProseWithSecrets from '#lib/components/players/EntryProseWithSecrets.svelte';
	import AuditFlagBadge from '#lib/components/audit/AuditFlagBadge.svelte';
	import { flaggedSentences } from '#lib/components/audit/flag-marks.ts';
	import CompleteEntryControl from '#lib/components/entry/CompleteEntryControl.svelte';
	import EntryReview from '#lib/components/entry/EntryReview.svelte';
	import PublicEntryView from '#lib/components/players/PublicEntryView.svelte';
	import { swallowHeldDecision } from '#lib/components/proposals/decision-keys.js';
	import RevealedVersionNotice from '#lib/components/players/RevealedVersionNotice.svelte';
	import type { SavedMark } from '#lib/components/entry/save-wait.js';
	import NewNames from '#lib/components/entry/NewNames.svelte';
	import PauseChips from '#lib/components/entry/PauseChips.svelte';
	import type { Paused } from '#lib/pause.ts';
	import EntrySections, {
		DEFAULT_SECTIONS_OPEN,
		type SectionOpenState
	} from '#lib/components/entry/EntrySections.svelte';
	import MarkdownEditor from '#lib/components/entry/MarkdownEditor.svelte';
	import { fetchEntryNames, withPageNames, type EntryNames } from '#lib/entry-names.ts';
	import LanguageControl from '#lib/components/entry/LanguageControl.svelte';
	import SessionOrdinalControl from '#lib/components/entry/SessionOrdinalControl.svelte';
	import {
		clearDraft,
		settleSave,
		draftKey,
		readDraft,
		writeDraft,
		type WritingDraft
	} from '#lib/components/entry/writing-draft.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import type { FactRow } from '#lib/components/entry/FactsPanel.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let t = $derived(messages(data.locale));
	// The shipped kind this entry renders as, which is what a cover's shape and the portrait
	// suggestion read; a GM's own kind answers with the kind it sits under (LOR-1230).
	const kinds = getKindCatalogue();
	const coverKind = $derived(kinds().root(data.entity.type));
	let readUrl = $derived(resolve(`w/${data.universe.slug}/e/${data.entity.slug}`));

	// ------------------------------------------------------------------ views and writing

	/** RD11: the entry as the players see it, reached from the pane. */
	let view = $state<'gm' | 'player'>('gm');
	let writing = $derived(view === 'gm' && page.url.searchParams.has('write'));

	// Every name of the world, for writing: fetched once the page is open, again when its data is,
	// which is when a save or a new entry may have changed it, and as writing starts, which retries
	// a reading that failed.
	let names = $state.raw<(EntryNames & { readFor: unknown }) | null>(null);
	$effect(() => {
		void writing;
		const readFor = data.mentionTargets;
		void fetchEntryNames(data.universe.slug).then((read) => {
			if (read) names = { ...read, readFor };
		});
	});
	let fresh = $derived(names?.readFor === data.mentionTargets);
	// The editor's preview draws the tokens the page does, for the names the page knows.
	let kindBySlug = $derived(new Map(data.mentionTargets.map((each) => [each.slug, each.kind])));
	let writingNames = $derived(
		(fresh ? names!.all : withPageNames(names?.all, data.mentionTargets)).map((each) => ({
			...each,
			kind: kindBySlug.get(each.slug)
		}))
	);
	let playerNames = $derived(
		fresh ? names!.players : withPageNames(names?.players, data.publicMentionTargets)
	);

	const storageKey = () => draftKey((page.data.user as { id: string }).id, data.entity.id);

	// svelte-ignore state_referenced_locally
	let body = $state(data.entity.body);
	// svelte-ignore state_referenced_locally
	let base = $state(data.entity.body);
	/** The draft in the browser follows `body` only once it has been read back. */
	let tracking = $state(false);
	let unsaved = $state<WritingDraft | null>(null);
	/** Cancelled text, offered back for a while. */
	let discarded = $state<WritingDraft | null>(null);
	let discardedTimer: ReturnType<typeof setTimeout> | undefined;
	let editor = $state<ReturnType<typeof MarkdownEditor> | null>(null);
	/** LOR-1317: what the GM paused on while writing. */
	let paused = $state<Paused | null>(null);

	$effect(() => {
		if (writing) {
			untrack(() => {
				const draft = readDraft(localStorage, storageKey());
				body = draft?.body ?? data.entity.body;
				base = draft?.base ?? data.entity.body;
				tracking = true;
				void tick().then(() => editor?.focus());
			});
		} else {
			untrack(() => {
				tracking = false;
				paused = null;
				const draft = readDraft(localStorage, storageKey());
				unsaved = draft && draft.body !== data.entity.body ? draft : null;
			});
		}
	});
	$effect(() => {
		if (tracking) writeDraft(localStorage, storageKey(), { body, base });
	});

	function startWriting(): void {
		discarded = null;
		theirs = null;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `readUrl` is resolved
		void goto(`${readUrl}?write`, { reset: false });
	}

	function leaveWriting(): Promise<void> {
		return goto(readUrl, { reset: false, replace: true });
	}

	/** Text just thrown away is offered back for a while. */
	function offerBack(draft: WritingDraft | null): void {
		clearTimeout(discardedTimer);
		discarded = draft;
		if (draft) discardedTimer = setTimeout(() => (discarded = null), 8000);
	}

	function cancelWriting(): void {
		offerBack(body === base ? null : { body, base });
		tracking = false;
		clearDraft(localStorage, storageKey(), body);
		void leaveWriting();
	}

	function takeBack(draft: WritingDraft): void {
		writeDraft(localStorage, storageKey(), draft);
		startWriting();
	}

	function discardUnsaved(): void {
		if (!unsaved) return;
		offerBack(unsaved);
		clearDraft(localStorage, storageKey(), unsaved.body);
		unsaved = null;
	}

	let saving = $state(false);
	let saveError = $state<string | null>(null);
	let saved = $state<SavedMark | null>(null);
	/** What a refused save found in the entry: the next Save replaces it, knowingly. */
	let theirs = $state<string | null>(null);
	let refusal = $state<HTMLElement>();
	let elsewhere = $state<HTMLElement>();
	/** A refused save says so at the top, which a long text has scrolled away: it is brought to
	 * sight and to the keyboard, so that no second Save replaces a version nobody read. */
	async function showRefusal(): Promise<void> {
		await tick();
		const notice = saveError === null ? elsewhere : refusal;
		notice?.scrollIntoView({ block: 'center' });
		notice?.focus({ preventScroll: true });
	}
	let saveForm = $state<HTMLFormElement | null>(null);

	const saveShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'save')!;
	function onWindowKeydown(event: KeyboardEvent): void {
		if (!writing || !matchesShortcut(event, saveShortcut)) return;
		event.preventDefault();
		// A held key saves once: after a refusal its repeat would confirm an overwrite of text
		// nobody has read.
		if (!saving && !event.repeat) saveForm?.requestSubmit();
	}

	// ------------------------------------------------------------------ pane

	let review = $derived(data.review);
	let pendingCount = $derived(review ? review.drafted.length + review.undrafted.length : 0);
	let reviewPane = $state<ReturnType<typeof EntryReview> | null>(null);
	let completing = $state(false);
	/** What the last completion said when it drafted nothing, and whether credits would fix it. */
	let completeMessage = $state<{ words: string; outOfCredits: boolean } | null>(null);

	async function onDrafted(): Promise<void> {
		await tick();
		reviewPane?.focusDecisions();
	}

	let activeFact = $state<FactRow | null>(null);
	let highlightSpan = $derived<FactSpan | null>(activeFact?.span ?? null);
	let sectionsOpen = $state<SectionOpenState>({ ...DEFAULT_SECTIONS_OPEN });

	const motion = (): ScrollBehavior =>
		matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

	async function toggleFact(fact: FactRow): Promise<void> {
		activeFact = activeFact?.id === fact.id ? null : fact;
		if (!activeFact?.span) return;
		await tick();
		// The sentence is above the list: it comes into view.
		document
			.querySelector('mark.factspan')
			?.scrollIntoView({ behavior: motion(), block: 'center' });
	}

	async function openSection(id: keyof SectionOpenState): Promise<void> {
		sectionsOpen[id] = true;
		await tick();
		document
			.getElementById(`entry-detail-${id}`)
			?.scrollIntoView({ behavior: motion(), block: 'start' });
	}

	/** LOR-1276: the mark on a sentence leads to its flag's card in the pane. False when the
	 * card is not there, and the link then goes to `Da decidere`. */
	function showFlag(id: string): boolean {
		const card = document.querySelector<HTMLElement>(
			`#entry-detail-audit [data-flag-id="${CSS.escape(id)}"]`
		);
		if (!card) return false;
		sectionsOpen.audit = true;
		void tick().then(() => {
			card.focus({ preventScroll: true });
			// From its title down: a card with two quotes is taller than a phone.
			card.scrollIntoView({ block: 'start' });
		});
		return true;
	}

	const mapHref = $derived(
		resolve(`w/${data.universe.slug}/map?entry=${encodeURIComponent(data.entity.slug)}`)
	);

	/** RD9: what a reading made of this entry's own sentences. */
	let readLines = $derived([
		...data.relations
			.filter((relation) => relation.read?.some((s) => s.entry.id === data.entity.id))
			.map(
				(relation) =>
					`${data.entity.name} ${relationWord(t.relationTypeLabel, relation)} ${relation.other.name}`
			),
		...data.facts
			.filter((fact) => fact.read && !fact.sourceEntry)
			.map((fact) => stripMentionSyntax(fact.statement))
	]);

	// ------------------------------------------------------------------ the map and the links

	/** What is really happening to the last save, as `EntryReview` hears it. */
	let phase = $state<'idle' | 'reading' | 'answered'>('idle');
	let touched = $derived(review?.touched ?? []);
	/** A phone's strip holds fewer than the map beside the text. */
	let windowWidth = $state(0);
	let strip = $derived(windowWidth > 0 && windowWidth < 640);
	let around = $derived(
		neighbourhood(
			data.relations.map((relation) => ({
				other: relation.other,
				validFrom: relation.validFrom,
				validTo: relation.validTo,
				link: {
					words: relationWord(t.relationTypeLabel, relation),
					style: relation.derived ? ('derived' as const) : ('written' as const),
					read: relation.read !== null
				}
			})),
			{
				touched,
				answered: phase === 'answered',
				mentioned: new Set(mentionNames(data.entity.body).map((name) => name.toLowerCase())),
				session: data.sessions.at(-1)?.ordinal ?? null,
				strip
			}
		)
	);
	/** The map gives way to what there is to do beside it. */
	let compact = $derived(
		writing ||
			saved !== null ||
			phase !== 'idle' ||
			pendingCount > 0 ||
			completing ||
			completeMessage !== null ||
			(review?.newNames.length ?? 0) > 0
	);
	/** One link or none needs less room than a neighbourhood. */
	let sparse = $derived(around.total <= 1);
	/** What a save asks stands above the text on a phone, except while writing again, when
	 * nothing may push the line being typed. */
	let savedFirst = $derived(saved !== null && !writing);
	function openEntry(slug: string): void {
		void goto(resolve(`w/${data.universe.slug}/e/${slug}`));
	}

	/** Proposals on a phone stand under the text unless a save here asked for them, and then the
	 * strip carries the way to them. */
	let waitingBelow = $derived(pendingCount > 0 && saved === null && !writing);

	/** As many links as the list shows before it is asked for the rest. */
	const FIRST_LINKS = 10;
	let allLinks = $state(false);
	let linksCard = $state<HTMLElement | null>(null);
	// Without script every link is in the list; the rest are folded once the button works.
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});
	let listed = $derived(
		allLinks || !mounted ? data.relations : data.relations.slice(0, FIRST_LINKS)
	);
	// A derived link is listed but is not one the GM wrote: the count is theirs (LOR-1236).
	let linkCount = $derived(data.relations.filter((relation) => !relation.derived).length);

	/** Who can see the entry, said under its name (guardrail 6). */
	let audience = $derived.by(() => {
		if (data.entity.visibility === 'gm_only')
			return { icon: LockIcon, words: t.entry.page.onlyYou };
		if (!data.entity.revealedIn) return { icon: EyeOffIcon, words: t.entry.page.unrevealed };
		const words = data.entity.revealedIn.partial ? t.entry.page.knownInPart : t.entry.page.known;
		return { icon: EyeIcon, words };
	});

	// ------------------------------------------------------------------ media

	let mediaSectionData = $derived({
		entitySlug: data.entity.slug,
		entityName: data.entity.name,
		entityType: coverKind,
		aiEnabled: data.universe.aiEnabled,
		hasImageStyle: data.universe.hasImageStyle,
		assets: data.media.assets,
		coverAssetId: data.entity.coverAssetId,
		styleModifier: data.media.style.modifier,
		entityImagePromptModifier: data.entity.imagePromptModifier,
		portraitPrice: data.media.generate.portrait.price,
		variantsPrice: data.media.generate.variants.price,
		portraitModel: data.media.generate.portrait.model,
		variantsModel: data.media.generate.variants.model
	});
	// The GM's own media route; `/p/<slug>` resolves its own (guardrail 6).
	let coverUrl = $derived(
		data.entity.coverAssetId
			? resolve(`w/${data.universe.slug}/e/${data.entity.slug}/media/${data.entity.coverAssetId}`)
			: null
	);
	/** A person or a thing is drawn upright, beside the name; the rest is a band over it. */
	let portrait = $derived(coverKind === 'character' || coverKind === 'item');
	let title = $derived(
		view === 'player' ? (data.playersView?.entity.name ?? data.entity.name) : data.entity.name
	);
</script>

<svelte:head><title>{tabTitle(data.entity.name, data.universe.name)}</title></svelte:head>

<!-- LOR-1581: the "Players view" is what `/p` shows of this entry and nothing else, under the
     name the players know it by. No proposal, marking or GM control is drawn there; only the
     way back. -->
<Page width="wide" bare {title}>
	<div class="@container">
		<div class={['entry-layout', view === 'player' && 'entry-alone']}>
			<header class="entry-head min-w-0 rounded-t-surface bg-panel">
				{#if view === 'gm' && coverUrl && !portrait}
					<div class="overflow-hidden rounded-t-surface bg-panel-2">
						<img
							src={coverUrl}
							alt={data.entity.name}
							class="aspect-[2/1] max-h-80 w-full object-cover @min-[36rem]:aspect-[16/9]"
							style="object-position: {COVER_POSITION[coverKind]}"
						/>
					</div>
				{/if}
				<div
					class="flex items-center justify-between gap-3 px-5 pt-5 pb-3 @min-[36rem]:gap-5 @min-[52rem]:px-10 @min-[52rem]:pt-9"
				>
					<div class="flex min-w-0 items-start gap-2.5 @min-[52rem]:gap-4">
						<KindSymbol kind={coverKind} size="lg" class="size-8 @min-[36rem]:size-14" />
						<h1
							class={[
								'min-w-0 font-display text-balance [overflow-wrap:anywhere] text-ink',
								title.length > 40 ? 'text-page-title' : 'text-page-title @min-[36rem]:text-display'
							]}
						>
							{title}
						</h1>
					</div>
					{#if view === 'gm' && coverUrl && portrait}
						<img
							src={coverUrl}
							alt={data.entity.name}
							class="aspect-[3/4] w-18 shrink-0 rounded-lg bg-panel-2 object-cover object-top @min-[36rem]:w-40 @min-[52rem]:w-48"
						/>
					{/if}
				</div>
			</header>

			{#if view === 'player'}
				<div class="entry-body rounded-b-surface bg-panel px-5 pt-3 pb-8 @min-[52rem]:px-10">
					<div class="mb-6 flex min-h-11 flex-wrap items-center justify-between gap-2">
						<p class="text-meta text-ink-2">
							{data.playersView
								? t.entry.prose.playerPreviewActive
								: t.entry.prose.playersViewNothing}
						</p>
						<Button type="button" variant="secondary" size="sm" onclick={() => (view = 'gm')}>
							{t.entry.page.backToGm}
						</Button>
					</div>
					{#if data.playersView}
						<PublicEntryView
							universe={data.universe}
							view={data.playersView}
							locale={data.locale}
						/>
					{/if}
				</div>
			{:else}
				<div
					class={[
						'entry-body min-w-0 rounded-b-surface bg-panel px-5 pt-3 pb-6 @min-[52rem]:min-h-[calc(100dvh-22rem)] @min-[52rem]:px-10 @min-[52rem]:pb-10',
						savedFirst && 'rounded-t-surface @min-[52rem]:rounded-t-none'
					]}
				>
					<!-- Each a quiet line under the name, with no box round it (LV1). -->
					{#if saveError}
						<p
							bind:this={refusal}
							tabindex="-1"
							class="mb-3 rounded-xs text-meta font-medium text-danger focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
							role="alert"
						>
							{saveError}
						</p>
					{/if}

					{#if data.olderVersion}
						<div class="mb-3">
							<RevealedVersionNotice
								drift={data.olderVersion}
								universeSlug={data.universe.slug}
								locale={data.locale}
								quiet
							/>
						</div>
					{/if}

					{#if writing}
						{#if theirs !== null || base !== data.entity.body}
							<div
								bind:this={elsewhere}
								tabindex="-1"
								class="mb-4 rounded-xs text-meta focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-panel focus-visible:outline-none"
								role="alert"
							>
								<p class="font-medium text-warn">{t.entry.page.changedElsewhere}</p>
								{#if theirs !== null}
									<p class="mt-2 font-medium text-muted">
										{t.proposals.diffCard.currentText}
									</p>
									<p
										class="max-h-48 overflow-y-auto text-body whitespace-pre-wrap text-ink"
										data-current-text
									>
										{theirs}
									</p>
								{/if}
							</div>
						{/if}
						<MarkdownEditor
							bind:this={editor}
							inPlace
							bind:value={body}
							targets={writingNames}
							namesLoading={names === null}
							selfSlug={data.entity.slug}
							onpause={(at) => (paused = at)}
							tint={(text) =>
								flaggedSentences(text, data.entity.slug, data.audit.flags).flatMap(
									(mark) => mark.parts
								)}
							locale={data.locale}
							imageInsert={{
								universeSlug: data.universe.slug,
								entitySlug: data.entity.slug,
								entityName: data.entity.name,
								entityType: coverKind,
								assets: data.media.assets.filter((asset) => asset.mimeType.startsWith('image/')),
								aiEnabled: data.universe.aiEnabled,
								hasImageStyle: data.universe.hasImageStyle,
								scene: data.media.scene
							}}
							preview={{
								universeSlug: data.universe.slug,
								publicMentionTargets: playerNames
							}}
						>
							{#snippet actions()}
								<Button type="button" variant="ghost" disabled={saving} onclick={cancelWriting}>
									{t.entry.page.cancel}
								</Button>
								<Button
									type="button"
									busy={saving}
									busyLabel={t.entry.editor.saving}
									hint={formatShortcut(saveShortcut)}
									onclick={() => saveForm?.requestSubmit()}
									onkeydown={swallowHeldDecision}
								>
									{data.savePrice ? t.entry.editor.saveFor(data.savePrice) : t.entry.editor.save}
								</Button>
							{/snippet}
						</MarkdownEditor>
						<form
							bind:this={saveForm}
							method="POST"
							action="?/save"
							use:enhance={() => {
								saving = true;
								saveError = null;
								const sent = body;
								return async ({ result, update }) => {
									if (result.type === 'success' && result.data?.saved) {
										const mark = result.data.saved as SavedMark;
										tracking = false;
										await update({ reset: false });
										saved = mark;
										theirs = null;
										const then = settleSave(localStorage, storageKey(), {
											sent,
											current: body,
											saved: data.entity.body
										});
										if (then === 'leave') await leaveWriting();
										else {
											base = data.entity.body;
											tracking = true;
										}
										void refreshLoremaster(data.universe.slug);
									} else if (result.type === 'failure') {
										if (typeof result.data?.conflict === 'string') {
											theirs = result.data.conflict;
											base = result.data.conflict;
										} else {
											saveError = String(result.data?.saveError ?? '');
										}
										void showRefusal();
									} else {
										await update({ reset: false });
									}
									saving = false;
								};
							}}
						>
							<input type="hidden" name="body" value={body} />
							<input type="hidden" name="base" value={base} />
						</form>

						<div class="mt-6 flex flex-col gap-4 border-t border-line pt-4">
							{#if data.entity.sessionOrdinal !== null}
								<SessionOrdinalControl
									ordinal={data.entity.sessionOrdinal}
									locale={data.locale}
									universeSlug={data.universe.slug}
								/>
							{/if}
							<LanguageControl
								language={data.entity.language}
								languageSource={data.entity.languageSource}
								locale={data.locale}
							/>
						</div>
					{:else}
						<!-- As high as the formatting bar that takes its place, so the text does not move
						     when writing starts. -->
						<div class="mb-6 flex min-h-11 items-center gap-2" data-entry-row>
							<!-- Only the first words swap: who sees it and what there is to check are said
							     whatever is unsaved, and Write is always there. -->
							<div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
								{#if discarded}
									<span class="text-meta text-ink-2" role="status">{t.entry.page.discarded}</span>
									<Button
										type="button"
										variant="link"
										size="sm"
										onclick={() => discarded && takeBack(discarded)}
									>
										{t.entry.page.undo}
									</Button>
								{:else if unsaved}
									<span class="text-meta font-semibold text-warn">{t.entry.page.unsaved}</span>
									<Button type="button" variant="secondary" size="sm" onclick={startWriting}>
										{t.entry.page.resume}
									</Button>
									<Button type="button" variant="ghost" size="sm" onclick={discardUnsaved}>
										{t.entry.page.discard}
									</Button>
								{:else}
									<!-- On a phone the token by the name says it, and the word is for a reader. -->
									<span
										class="inline-block text-body font-semibold text-ink-2 first-letter:uppercase @max-[36rem]:sr-only"
									>
										{kinds().label(data.entity.type, t.proposals.diffCard.entityTypeLabel)}
									</span>
								{/if}
								<Badge icon={audience.icon}>{audience.words}</Badge>
								{#if saved}
									<Badge variant="ok">{t.entry.page.saved}</Badge>
								{/if}
								<AuditFlagBadge
									count={data.audit.flags.length}
									onOpen={() => void openSection('audit')}
									locale={data.locale}
								/>
								{#if data.notReadYet}
									<span class="text-meta text-muted" data-not-read-yet>
										{t.entry.complete.notReadYet}
									</span>
								{/if}
							</div>
							<CompleteEntryControl
								aiEnabled={data.universe.aiEnabled}
								price={data.complete.price}
								locale={data.locale}
								bind:running={completing}
								onMessage={(message) => (completeMessage = message)}
								onDrafted={() => void onDrafted()}
							/>
							<Button type="button" onclick={startWriting}>{t.entry.page.write}</Button>
						</div>
						{#if data.universe.aiEnabled && !data.complete.emptyIsFree && data.complete.price > 0}
							<p class="-mt-3 mb-5 text-meta text-muted">
								{t.entry.complete.emptyNowCharged(data.complete.price)}
							</p>
						{/if}
						{#if !data.universe.aiEnabled}
							<!-- Guardrail 4: the reason is a plain, always-visible sentence. -->
							<div class="-mt-3 mb-5">
								<LoremasterFace face="asleep" sentence={t.entry.complete.aiOff} size={32} />
							</div>
						{/if}
						<EntryProseWithSecrets
							body={data.entity.body}
							universeSlug={data.universe.slug}
							mentionTargets={data.mentionTargets}
							publicMentionTargets={data.publicMentionTargets}
							locale={data.locale}
							language={data.entity.language}
							{highlightSpan}
							markedSentences={new Map(
								(review ? data.markedSentences : []).map((m) => [
									m.sentence,
									{ proposalId: m.proposalId, planId: m.planId }
								])
							)}
							showViewControl={false}
							flags={data.audit.flags}
							entrySlug={data.entity.slug}
							onFlag={showFlag}
						/>
					{/if}
				</div>

				<div class="entry-side">
					<!-- On a phone it never stands above the text being written. -->
					<div
						class={[
							'entry-map relative bg-panel pt-2 @min-[52rem]:rounded-surface @min-[52rem]:pt-0 @min-[52rem]:pb-0',
							// What a save asks stands under it on a phone, so the card closes here.
							savedFirst && 'rounded-b-surface',
							writing && 'entry-map-late rounded-surface'
						]}
					>
						<!-- On a phone what waits is under the text: the way to it is on the strip, above
						     the map and never over it. -->
						{#if waitingBelow}
							<Button
								href="#entry-review"
								variant="secondary"
								size="sm"
								class="relative z-10 mx-3 mb-1 @min-[52rem]:hidden"
							>
								{t.entry.page.toDecide(pendingCount)}
							</Button>
						{/if}
						<div
							class={[
								'h-30 @min-[36rem]:h-56 @min-[52rem]:transition-[height] @min-[52rem]:duration-panel @min-[52rem]:ease-arrive',
								compact
									? '@min-[52rem]:h-80'
									: sparse
										? '@min-[52rem]:h-64'
										: '@min-[52rem]:h-[max(24rem,calc(100dvh-8rem))]'
							]}
						>
							<EntryMap
								entry={data.entity}
								neighbours={around.shown}
								named={around.named}
								reading={phase === 'reading'}
								label={t.entry.page.map(data.entity.name)}
								onopen={openEntry}
							/>
						</div>
						<!-- On a phone the whole strip opens the full map on this entry. -->
						<!-- For a finger; a keyboard and a reader have the button. -->
						<a
							href={mapHref}
							class="absolute inset-0 @min-[52rem]:hidden"
							tabindex="-1"
							aria-hidden="true"
						></a>
						<Button
							href={mapHref}
							variant="secondary"
							size="icon"
							class="absolute top-3 right-3 @max-[52rem]:pointer-events-none @max-[52rem]:opacity-0 @max-[52rem]:focus-visible:opacity-100"
							aria-label={t.entry.page.openInMap}
							title={t.entry.page.openInMap}
						>
							<MaximizeIcon aria-hidden="true" />
						</Button>
						<!-- What a strip has no room for is counted on it, and listed under the text. -->
						{#if around.more > 0}
							<p
								class="pointer-events-none absolute right-3 bottom-0 text-meta font-semibold text-muted"
								data-more-on-map
							>
								+{around.more}
							</p>
						{/if}
						{#if around.total > around.shown.length}
							<p
								class="pointer-events-none absolute bottom-2 left-5 text-meta text-muted @max-[52rem]:sr-only"
							>
								{t.entry.page.shownOnMap(around.shown.length, around.total)}
							</p>
						{/if}
					</div>

					<div class={['entry-now space-y-4 empty:hidden', savedFirst && 'entry-now-first']}>
						{#if completing}
							<div class="rounded-surface bg-panel p-4">
								<ModelRunning label={t.entry.complete.running} locale={data.locale} />
							</div>
						{:else if completeMessage}
							<p class="rounded-surface bg-panel p-4 text-meta text-muted">
								{completeMessage.words}
								{#if completeMessage.outOfCredits}
									<InlineLink href={resolve('settings/billing')}>
										{t.universe.ask.noCredits.plans}
									</InlineLink>
								{/if}
							</p>
						{/if}

						{#if review}
							<div class={['empty:hidden', writing && 'hidden']}>
								<EntryReview
									bind:this={reviewPane}
									bind:phase
									{review}
									universeSlug={data.universe.slug}
									entitySlug={data.entity.slug}
									aiEnabled={data.universe.aiEnabled}
									{saved}
									locale={data.locale}
									onThisEntryChanged={() => void refreshAll()}
								/>
							</div>
							<NewNames
								names={review.newNames}
								universeSlug={data.universe.slug}
								entryName={data.entity.name}
								entries={writingNames}
								locale={data.locale}
							/>
						{/if}

						{#if writing}
							<PauseChips
								{paused}
								universeSlug={data.universe.slug}
								entitySlug={data.entity.slug}
								entryName={data.entity.name}
								saved={data.entity.body}
								entries={writingNames}
								asked={review?.newNames.map((name) => name.name) ?? []}
								locale={data.locale}
								onLink={(name, sentence) => editor?.linkName(name, sentence) ?? false}
								onUnlink={(name) => editor?.unlinkName(name)}
								onFocusText={() => editor?.focus()}
							/>
						{/if}

						{#if (writing || saved) && readLines.length > 0}
							<div
								class="space-y-1 rounded-surface bg-panel p-4 text-meta text-muted"
								data-what-was-read
							>
								<h2 class="font-semibold text-ink-2">{t.entry.page.whatWasRead}</h2>
								{#each readLines as line, i (i)}
									<p>{line}</p>
								{/each}
							</div>
						{/if}
					</div>

					<section
						bind:this={linksCard}
						id="entry-detail-relations"
						class="entry-links relative scroll-mt-4 rounded-surface bg-panel p-5 @min-[52rem]:p-6"
						aria-labelledby="entry-links-title"
					>
						<h2 id="entry-links-title" class="mb-3 font-display text-head text-ink">
							{t.entry.sections.relations}
							<span class="font-sans text-meta font-normal text-muted">{linkCount}</span>
						</h2>
						<RelationsPanel
							relations={listed}
							universeSlug={data.universe.slug}
							locale={data.locale}
							sessions={data.sessions}
						/>
						{#if mounted && data.relations.length > FIRST_LINKS}
							<Button
								type="button"
								variant="ghost"
								size="sm"
								class="mt-3"
								aria-expanded={allLinks}
								onclick={() => (allLinks = !allLinks)}
							>
								{allLinks
									? t.entry.page.fewerLinks
									: t.entry.page.moreLinks(data.relations.length - FIRST_LINKS)}
							</Button>
						{/if}
						<MentionPreview
							container={linksCard}
							universeSlug={data.universe.slug}
							surface="gm"
							locale={data.locale}
						/>
					</section>
				</div>

				<div class="entry-about min-w-0 empty:hidden">
					{#if !writing}
						<EntrySections
							universeSlug={data.universe.slug}
							aliases={data.entity.aliases}
							onPlayersView={() => (view = 'player')}
							entityId={data.entity.id}
							visibility={data.entity.visibility}
							facts={data.facts}
							notReadYet={data.notReadYet}
							history={data.history}
							audit={data.audit.flags}
							bind:open={sectionsOpen}
							activeFactId={activeFact?.id ?? null}
							onFactToggle={(fact) => void toggleFact(fact)}
							media={mediaSectionData}
							revealedIn={data.entity.revealedIn}
							locale={data.locale}
						/>
						<p class="px-5 py-4 text-meta @min-[52rem]:px-7">
							<InlineLink href={resolve(`w/${data.universe.slug}/e/${data.entity.slug}/delete`)}>
								{t.entry.deletion.link}
							</InlineLink>
						</p>
					{/if}
				</div>
			{/if}
		</div>
	</div>
</Page>

<svelte:window onkeydown={onWindowKeydown} bind:innerWidth={windowWidth} />

<style>
	/* One column, in the order a phone reads it: the name, the map's strip, what a save asks,
	 * the text, then the rest. The side's own box steps out of the way so its parts can stand
	 * among the others. */
	.entry-layout {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: 84rem;
		margin-inline: auto;
	}
	.entry-side {
		display: contents;
	}
	.entry-head {
		order: 1;
	}
	.entry-map {
		order: 2;
	}
	.entry-body {
		order: 4;
	}
	.entry-map.entry-map-late {
		order: 5;
		margin-top: 1rem;
	}
	.entry-now {
		order: 5;
		margin-top: 1rem;
	}
	.entry-now.entry-now-first {
		order: 3;
		margin-block: 1rem;
	}
	.entry-links {
		order: 6;
		margin-top: 1rem;
	}
	.entry-about {
		order: 7;
		margin-top: 1rem;
	}

	/* A caret scrolled into view stops above the save bar, not under it. */
	:global(main:has([data-save-bar])) {
		scroll-padding-bottom: 8rem;
	}

	/* Two columns once the page has room for both, whatever is open beside it. */
	@container (min-width: 52rem) {
		.entry-layout:not(.entry-alone) {
			display: grid;
			grid-template-columns: minmax(0, 1fr) clamp(18rem, 42%, 30rem);
			grid-template-rows: auto auto 1fr;
			column-gap: 1rem;
			align-items: start;
		}
		.entry-head {
			grid-area: 1 / 1;
		}
		.entry-body {
			grid-area: 2 / 1;
		}
		.entry-about {
			grid-area: 3 / 1;
		}
		.entry-side {
			display: flex;
			flex-direction: column;
			gap: 1rem;
			min-width: 0;
			grid-column: 2;
			grid-row: 1 / span 3;
		}
		.entry-now,
		.entry-now.entry-now-first,
		.entry-map.entry-map-late,
		.entry-links {
			margin: 0;
		}
	}
</style>
