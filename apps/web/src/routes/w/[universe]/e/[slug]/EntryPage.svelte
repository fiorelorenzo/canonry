<script lang="ts">
	/**
	 * LOR-1594 (RD7 to RD9): the one page an entry is read, written and decided on. Reading is
	 * the text in the reading face with the entry's pane beside it (under it on a phone).
	 * Writing happens where reading does, in the same column: the address carries `?write`, the
	 * row of links above the text becomes the formatting bar, and unsaved text is kept in the
	 * browser until it is saved or cancelled. After a save the pane says what the change touches
	 * and the decisions happen there (`EntryReview`).
	 *
	 * The route mounts this once per entry, so nothing here has to be reset between entries.
	 */
	import { tick, untrack } from 'svelte';
	import XIcon from '@lucide/svelte/icons/x';
	import { enhance } from '$app/forms';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { page } from '$app/state';
	import { matchesShortcut, formatShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { stripMentionSyntax, type FactSpan } from '#lib/markdown.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';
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
	import EntryCover from '#lib/components/media/EntryCover.svelte';
	import EntryCoverPlaceholder from '#lib/components/media/EntryCoverPlaceholder.svelte';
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
	let writingNames = $derived(fresh ? names!.all : withPageNames(names?.all, data.mentionTargets));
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
	let completeMessage = $state<string | null>(null);

	async function onDrafted(): Promise<void> {
		await tick();
		reviewPane?.focusDecisions();
	}

	let activeFact = $state<FactRow | null>(null);
	let highlightSpan = $derived<FactSpan | null>(activeFact?.span ?? null);
	let sectionsOpen = $state<SectionOpenState>({ ...DEFAULT_SECTIONS_OPEN });

	function toggleFact(fact: FactRow): void {
		activeFact = activeFact?.id === fact.id ? null : fact;
	}

	async function openSection(id: keyof SectionOpenState): Promise<void> {
		sectionsOpen[id] = true;
		await tick();
		document
			.getElementById(`entry-detail-${id}`)
			?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

	/** The links the GM wrote first; a derived one is dotted (RD3) and a read one says so (B130). */
	let links = $derived(
		[...data.relations].sort((a, b) => Number(a.derived) - Number(b.derived)).slice(0, 3)
	);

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
</script>

<svelte:head><title>{data.entity.name} &middot; {data.universe.name}</title></svelte:head>

<!-- LOR-1581: the "Players view" is what `/p` shows of this entry and nothing else, under the
     name the players know it by. No proposal, marking or GM control is drawn there; only the
     way back. -->
<Page
	width="working"
	title={view === 'player' ? (data.playersView?.entity.name ?? data.entity.name) : data.entity.name}
>
	{#snippet titleAdornment()}
		{#if view === 'gm'}
			<AuditFlagBadge
				count={data.audit.flags.length}
				onOpen={() => void openSection('audit')}
				locale={data.locale}
			/>
		{/if}
	{/snippet}
	{#snippet actions()}
		{#if view === 'player'}
			<Button type="button" variant="secondary" onclick={() => (view = 'gm')}>
				{t.entry.page.backToGm}
			</Button>
		{:else if writing}
			<!-- An icon on a phone, so the two sit on the title's row as Write does and the text
			     stays where it was. -->
			<Button
				type="button"
				variant="ghost"
				class="max-sm:size-10 max-sm:px-0"
				disabled={saving}
				onclick={cancelWriting}
			>
				<XIcon aria-hidden="true" class="sm:hidden" />
				<span class="max-sm:sr-only">{t.entry.page.cancel}</span>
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
		{:else}
			{#if saved}
				<Badge variant="ok">{t.entry.page.saved}</Badge>
			{/if}
			{#if pendingCount > 0}
				<Button href="#entry-review" variant="secondary" class="lg:hidden">
					{t.entry.page.toDecide(pendingCount)}
				</Button>
			{/if}
			<Tooltip.Provider delayDuration={400}>
				<CompleteEntryControl
					aiEnabled={data.universe.aiEnabled}
					price={data.complete.price}
					locale={data.locale}
					bind:running={completing}
					onMessage={(message) => (completeMessage = message)}
					onDrafted={() => void onDrafted()}
				/>
			</Tooltip.Provider>
			<Button type="button" onclick={startWriting}>{t.entry.page.write}</Button>
		{/if}
	{/snippet}

	{#if view === 'player'}
		<p class="mb-6 border-b border-line pb-3 text-meta text-muted">
			{data.playersView ? t.entry.prose.playerPreviewActive : t.entry.prose.playersViewNothing}
		</p>
		{#if data.playersView}
			<PublicEntryView universe={data.universe} view={data.playersView} locale={data.locale} />
		{/if}
	{:else}
		<div class="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-8">
			<article class="entry-article min-w-0">
				<div class="lg:hidden">
					{#if coverUrl}
						<EntryCover src={coverUrl} alt={data.entity.name} entityType={coverKind} />
					{/if}
				</div>

				<div class="mb-4 flex flex-wrap items-center gap-2 text-meta text-muted">
					<KindSymbol kind={coverKind} size="sm" />
					<span class="font-semibold text-ink-2">
						{kinds().label(data.entity.type, t.proposals.diffCard.entityTypeLabel)}
					</span>
					<span>{t.entry.prose.gmViewDescription}</span>
					{#if data.notReadYet && !writing}
						<span data-not-read-yet>{t.entry.complete.notReadYet}</span>
					{/if}
					{#if !data.universe.aiEnabled}
						<!-- Guardrail 4: the reason is a plain, always-visible sentence. -->
						<LoremasterFace face="asleep" sentence={t.entry.complete.aiOff} size={22} />
					{/if}
				</div>

				{#if saveError}
					<Notice tone="danger" class="mb-4" role="alert">{saveError}</Notice>
				{/if}

				{#if data.olderVersion}
					<div class="mb-4">
						<RevealedVersionNotice
							drift={data.olderVersion}
							universeSlug={data.universe.slug}
							locale={data.locale}
						/>
					</div>
				{/if}

				{#if writing}
					{#if theirs !== null || base !== data.entity.body}
						<Notice tone="warn" class="mb-4" role="alert">
							<p>{t.entry.page.changedElsewhere}</p>
							{#if theirs !== null}
								<p class="mt-2 text-meta font-medium text-muted">
									{t.proposals.diffCard.currentText}
								</p>
								<p class="max-h-48 overflow-y-auto whitespace-pre-wrap text-ink" data-current-text>
									{theirs}
								</p>
							{/if}
						</Notice>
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
					/>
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

					<div class="mt-10 flex flex-col gap-4 border-t border-line pt-4">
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
					<!-- One row high, like the formatting bar that takes its place, so the text does not
					     move when writing starts. -->
					<div
						class="relative mb-6 flex h-10 [scrollbar-width:none] items-center gap-2 overflow-x-auto overflow-y-hidden"
						data-entry-row
					>
						{#if discarded}
							<span class="text-meta whitespace-nowrap text-ink-2" role="status">
								{t.entry.page.discarded}
							</span>
							<Button
								type="button"
								variant="link"
								size="sm"
								onclick={() => discarded && takeBack(discarded)}
							>
								{t.entry.page.undo}
							</Button>
						{:else if unsaved}
							<span class="text-meta font-semibold whitespace-nowrap text-warn">
								{t.entry.page.unsaved}
							</span>
							<Button type="button" variant="secondary" size="sm" onclick={startWriting}>
								{t.entry.page.resume}
							</Button>
							<Button type="button" variant="ghost" size="sm" onclick={discardUnsaved}>
								{t.entry.page.discard}
							</Button>
						{:else if links.length > 0}
							{#each links as relation (relation.claimIds.join('|'))}
								<Chip
									href={resolve(`w/${data.universe.slug}/e/${relation.other.slug}`)}
									title={relationWord(t.relationTypeLabel, relation)}
									class={['shrink-0', relation.derived && 'border-dotted']
										.filter(Boolean)
										.join(' ')}
								>
									{#snippet leading()}
										<KindSymbol kind={kinds().root(relation.other.type)} size="sm" />
									{/snippet}
									{relation.other.name}
									{#if relation.read}
										<span class="font-normal text-muted" title={t.entry.relations.readNote}>
											{t.entry.relations.readBadge}
										</span>
									{/if}
									{#if relation.derived}
										<span class="sr-only">{t.entry.relations.derivedBadge}</span>
									{/if}
								</Chip>
							{/each}
							{#if data.relations.length > links.length}
								<Chip class="shrink-0" onclick={() => void openSection('relations')}>
									{t.entry.page.allLinks(data.relations.length)}
								</Chip>
							{/if}
							<Chip class="shrink-0" href={mapHref}>{t.entry.page.openInMap}</Chip>
						{/if}
					</div>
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
				<!-- An empty slot is an offer, so on a phone it comes after what there is to read. -->
				{#if !coverUrl && !writing}
					<div class="mt-6 lg:hidden">
						<EntryCoverPlaceholder
							universeSlug={data.universe.slug}
							{...mediaSectionData}
							locale={data.locale}
						/>
					</div>
				{/if}
			</article>

			<div class="mt-8 min-w-0 space-y-5 lg:mt-0">
				{#if completing}
					<div class="rounded-lg border border-line bg-panel-2 p-3">
						<ModelRunning label={t.entry.complete.running} locale={data.locale} />
					</div>
				{:else if completeMessage}
					<p class="rounded-lg border border-line bg-panel-2 p-3 text-meta text-muted">
						{completeMessage}
					</p>
				{/if}

				{#if review}
					<div class:hidden={writing}>
						<EntryReview
							bind:this={reviewPane}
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
					<div class="space-y-1 text-meta text-muted" data-what-was-read>
						<h2 class="font-semibold text-ink-2">{t.entry.page.whatWasRead}</h2>
						{#each readLines as line, i (i)}
							<p>{line}</p>
						{/each}
					</div>
				{/if}

				{#if !writing}
					<EntrySections
						universeSlug={data.universe.slug}
						aliases={data.entity.aliases}
						onPlayersView={() => (view = 'player')}
						entityId={data.entity.id}
						visibility={data.entity.visibility}
						relations={data.relations}
						facts={data.facts}
						history={data.history}
						audit={data.audit.flags}
						bind:open={sectionsOpen}
						activeFactId={activeFact?.id ?? null}
						onFactToggle={toggleFact}
						media={mediaSectionData}
						{coverUrl}
						revealedIn={data.entity.revealedIn}
						locale={data.locale}
						sessions={data.sessions}
					/>
					<p class="border-t border-line pt-4 text-meta">
						<InlineLink href={resolve(`w/${data.universe.slug}/e/${data.entity.slug}/delete`)}>
							{t.entry.deletion.link}
						</InlineLink>
					</p>
				{/if}
			</div>
		</div>
	{/if}
</Page>

<svelte:window onkeydown={onWindowKeydown} />
