<script lang="ts" module>
	import type { DecisionCardData } from '#lib/server/decision-card.ts';
	import type { DiffCandidateView } from './ProposalDiffCard.svelte';

	/** A card as this component draws it: the endpoint's answer, or the pane's own candidate. */
	export type ShownCard =
		| (Omit<Extract<DecisionCardData, { type: 'change' }>, 'candidate'> & {
				candidate: DiffCandidateView;
		  })
		| Exclude<DecisionCardData, { type: 'change' }>;
</script>

<script lang="ts" generics="Row extends DecisionRow">
	/**
	 * The one decision component (RD8): the card in view, whatever it is, with the line that says
	 * what was just decided and takes it back, its reject reasons, what went wrong and what a
	 * screen reader is told. The queue and the entry's pane both draw this; each decides only what
	 * is listed around it. In the queue (`stack`) the card fills the height it has, scrolls
	 * inside itself and keeps its buttons in a foot that does not move (LOR-2258).
	 */
	import { untrack } from 'svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import FlagCard from '#lib/components/audit/FlagCard.svelte';
	import CardPictures from './CardPictures.svelte';
	import CardStack from './CardStack.svelte';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { sameLink } from './queue.js';
	import EditCard from './EditCard.svelte';
	import LinkRows from './LinkRows.svelte';
	import { swipeable } from './swipe.ts';
	import { resolve } from '$app/paths';
	import NameCard from './NameCard.svelte';
	import ProposalDiffCard from './ProposalDiffCard.svelte';
	import RejectChips from './RejectChips.svelte';
	import { citedSentence } from './sentence.js';
	import { swallowEarlyClick } from './decision-keys.js';
	import { keyboardScrollable } from '#lib/utils/keyboard-scrollable.ts';
	import { watchKeyboard } from '#lib/utils/keyboard-inset.ts';
	import { linkOnKey, type DecisionRow, type Decisions, type Done } from './decisions.svelte.ts';

	let {
		decisions,
		card,
		universeSlug,
		locale,
		headingLevel,
		draftPrice = 0,
		drafting = false,
		onDraft,
		aiEnabled = true,
		stack = false,
		behind = 0,
		finished = false
	}: {
		decisions: Decisions<Row>;
		/** What is in view, or null while it is read or when nothing is. */
		card: ShownCard | null;
		universeSlug: string;
		locale: Locale;
		headingLevel: 2 | 3;
		/** What drafting one candidate costs, on the button that spends it. */
		draftPrice?: number;
		drafting?: boolean;
		onDraft?: (id: string) => void;
		/** False where writing is switched off: nothing is drafted. */
		aiEnabled?: boolean;
		/** The queue's form: a stack of cards with the reason in the open (LV6). */
		stack?: boolean;
		/** How many wait under the card in view. */
		behind?: number;
		/** The queue is done: nothing is asked any more, only the last decision can be undone. */
		finished?: boolean;
	} = $props();

	let t = $derived(messages(locale));
	let row = $derived(decisions.current);
	/** Buttons only where the card is the current one and still open. */
	let open = $derived(row?.outcome === 'pending');
	/** Where there is something to press at all: undo too is a decision. */
	let decides = $derived(!row?.settled);
	const KEYS = { accept: 'A', reject: 'S' };

	const can = $derived(
		row ? swipeable(row, card?.type === 'change' ? card.candidate : null) : null
	);

	/** A swipe says what the button of this card says. */
	const words = $derived.by(() => {
		if (card?.type === 'flag') {
			return { accept: '', reject: t.entry.audit.dismiss };
		}
		if (card?.type === 'name') {
			return { accept: t.entry.review.createEntry, reject: t.entry.review.notAnEntry };
		}
		if (card?.type === 'change' && card.candidate.mention) {
			return {
				accept: t.proposals.diffCard.mention.keep,
				reject: t.proposals.diffCard.mention.leave
			};
		}
		return { accept: t.proposals.diffCard.accept, reject: t.proposals.diffCard.reject };
	});

	let change = $derived(card?.type === 'change' ? card : null);
	let links = $derived(change?.links ?? []);
	let chosen = $derived(
		new Set(
			row
				? links.filter((link) => decisions.linksOn.has(linkOnKey(row!.id, link.key))).map(sameLink)
				: []
		).size
	);
	let editable = $derived(stack && open && decides ? change?.editable : undefined);
	let draft = $derived(
		row && decisions.editing === row.id ? decisions.drafts.get(row.id) : undefined
	);
	const editFormId = $props.id();
	let keyboard = $state(0);
	$effect(() => watchKeyboard((covered) => (keyboard = covered)));
	// While the GM writes, the buttons stand above the phone's keyboard.
	const raised = $derived(Boolean(draft) && keyboard > 0);

	/** Whether there is an accept on this card as it stands. */
	const acceptable = $derived.by(() => {
		if (!card) return false;
		if (card.type === 'name') return true;
		if (card.type !== 'change' || row?.card === 'undrafted') return false;
		const candidate = card.candidate;
		if (candidate.mention) return candidate.mention.linked;
		return candidate.waitingOnEntries.length === 0 && candidate.currentText === null;
	});

	/** RD3: dashed amber while proposed, a plain line for the GM's own, ink once accepted. */
	const frame = $derived.by(() => {
		if (card?.type === 'flag') return 'border-transparent';
		if (row?.outcome === 'accepted') return 'border-ink';
		if (row?.outcome !== 'pending') return 'border-transparent';
		const own = change && (change.candidate.origin === 'gm' || change.candidate.edited === true);
		return own ? 'border-line-2' : 'border-dashed border-lore-line';
	});

	function said(done: Done): string {
		const tq = t.proposals.queue;
		if (done.outcome === 'dropped') return tq.droppedLine(done.title);
		if (done.outcome === 'wrong') return tq.readingLine;
		if (done.outcome === 'joined') return tq.joinedLine(done.title);
		if (done.outcome === 'removed') return tq.removedLine(done.title);
		if (done.outcome === 'rejected') {
			const line = done.card === 'flag' ? tq.leftLine(done.title) : tq.rejectedLine(done.title);
			return done.fallen.length > 0 ? `${line} · ${tq.fallen(done.fallen.length)}` : line;
		}
		return [
			tq.acceptedToast(done.title),
			done.added > 0 ? tq.addedLinks(done.added) : null,
			done.linkFailure ? tq.linkFailed(done.linkFailure) : null,
			done.notice
		]
			.filter(Boolean)
			.join(' · ');
	}

	/** The reasons are asked for on the queue's line, which keeps one height. */
	let asking = $state<string | null>(null);

	// What is on screen, so a card that has only just appeared is not decided unread. The same
	// card read again (a reload) is not a new one.
	let seen = $derived(row && card ? `${row.id}\n${JSON.stringify(card)}` : null);
	$effect(() => {
		if (seen) untrack(() => decisions.arrived());
	});
</script>

<p class="sr-only" aria-live="polite" data-announcement>{decisions.announcement}</p>

{#snippet body()}
	{#if row && card}
		<!-- While a decision is being written the next card can be read, not pressed: a press
		     that would be dropped has nothing to land on. -->
		<fieldset class="contents" disabled={decisions.busy}>
			<!-- One card per proposal: no button survives from one card into the next. -->
			{#key row.id}
				{#if draft}
					<EditCard
						formId={editFormId}
						{draft}
						{locale}
						onSave={(edit) => void decisions.edit(row!.id, edit)}
						onCancel={() => decisions.cancelEdit()}
					/>
				{:else if card.type === 'flag'}
					<FlagCard
						flag={card.flag}
						{universeSlug}
						{locale}
						outcome={row.outcome}
						busy={decisions.busy}
						keys={decides ? KEYS : undefined}
						{headingLevel}
						onLeave={decides && !stack ? () => void decisions.decide('reject') : undefined}
						onReadingWrong={decides
							? (claimId) => void decisions.decide('readingWrong', { claimId })
							: undefined}
					/>
				{:else if card.type === 'name'}
					<NameCard
						name={card.name.name}
						kind={card.name.kind}
						quote={card.name.quote}
						entryName={card.entryName}
						{universeSlug}
						{locale}
						outcome={row.outcome}
						busy={decisions.busy}
						disabled={decisions.busy}
						keys={decides ? KEYS : undefined}
						onCreate={decides ? () => void decisions.decide('accept') : undefined}
						onDismiss={decides ? () => void decisions.decide('reject') : undefined}
						onUndo={decides ? () => void decisions.decide('undo') : undefined}
						footless={stack}
					/>
				{:else if row.card === 'undrafted'}
					<ProposalFrame decided={!open} data-proposal-id={row.id}>
						<svelte:element this={`h${headingLevel}`} class="font-serif text-title text-ink">
							{card.candidate.targetName ?? t.proposals.diffCard.newEntry}
						</svelte:element>
						<p class="mt-1 max-w-measure text-body text-ink-2">
							{aiEnabled ? t.proposals.queue.noText : t.entry.complete.aiOff}
						</p>
						<p class="mt-2 max-w-measure text-body text-ink-2">{card.candidate.rationale}</p>
						{#if card.sentence}
							{@const source = citedSentence(t, card.sentence)}
							<div class="mt-3">
								<EvidenceQuote quote={source.quote}>{source.cite}</EvidenceQuote>
							</div>
						{/if}
						<div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2" data-actions>
							{#if open && decides && !stack}
								{#if aiEnabled && onDraft}
									<Button
										type="button"
										variant="lore"
										busy={drafting}
										busyLabel={t.entry.review.drafting}
										onclick={() => onDraft(row!.id)}
									>
										{t.proposals.queue.draftLabel(1)}
										<Cost credits={draftPrice} what={t.credits.paid.draft} />
									</Button>
								{/if}
								<Button
									type="button"
									variant="secondary"
									disabled={drafting || decisions.busy}
									onclick={() => void decisions.decide('drop')}
								>
									{t.proposals.queue.drop}
								</Button>
							{/if}
							{#if card.candidate.targetSlug}
								<InlineLink href={resolve(`w/${universeSlug}/e/${card.candidate.targetSlug}`)}>
									{t.entry.audit.open(card.candidate.targetName ?? '')}
								</InlineLink>
							{/if}
						</div>
					</ProposalFrame>
				{:else}
					<ProposalDiffCard
						candidate={{
							...card.candidate,
							outcome: row.outcome,
							rejectReason: row.rejectReason ?? card.candidate.rejectReason
						}}
						{universeSlug}
						showRejectChips={false}
						keys={decides ? KEYS : undefined}
						sentence={card.sentence ? citedSentence(t, card.sentence) : undefined}
						{locale}
						{headingLevel}
						why={stack ? { sources: card.sources ?? {} } : undefined}
						onAccept={decides ? () => void decisions.decide('accept') : undefined}
						onReject={decides ? () => void decisions.decide('reject') : undefined}
						onRejectReason={(reason) => void decisions.pickReason(reason)}
						onUndo={decides ? () => void decisions.decide('undo') : undefined}
						onRemoveSentences={decides ? () => void decisions.decide('removeSentences') : undefined}
						onSameAs={decides
							? (sameAsId) => void decisions.decide('sameAs', { sameAsId })
							: undefined}
						onWidenAndAccept={decides ? () => void decisions.decide('widenAndAccept') : undefined}
						onOpenKept={decides ? () => void decisions.openKept(card.candidate.id) : undefined}
						onSettlePlot={decides
							? (choice) =>
									void decisions.settlePlot(card.candidate.id, choice, card.candidate.version ?? 0)
							: undefined}
						onlyYou={decisions.onlyYou.has(row.id)}
						onOnlyYou={decides
							? (value) =>
									value ? decisions.onlyYou.add(row.id) : decisions.onlyYou.delete(row.id)
							: undefined}
						footless={stack}
						entryText={card.entryText}
					/>
					{#if card.pictures}
						<CardPictures
							pictures={card.pictures}
							isOn={(id) => !decisions.picturesOff.has(linkOnKey(row!.id, id))}
							onToggle={open && decides
								? (id, on) =>
										on
											? decisions.picturesOff.delete(linkOnKey(row!.id, id))
											: decisions.picturesOff.add(linkOnKey(row!.id, id))
								: undefined}
							proposalId={row.id}
							{universeSlug}
							{locale}
							{headingLevel}
						/>
					{/if}
					{#if stack && links.length > 0}
						<LinkRows
							{links}
							isOn={(key) => decisions.linksOn.has(linkOnKey(row!.id, key))}
							onToggle={open && decides
								? (key, on) =>
										on
											? decisions.linksOn.add(linkOnKey(row!.id, key))
											: decisions.linksOn.delete(linkOnKey(row!.id, key))
								: undefined}
							isOnlyYou={(key) => decisions.onlyYou.has(key)}
							onOnlyYou={open && decides
								? (key, on) => (on ? decisions.onlyYou.add(key) : decisions.onlyYou.delete(key))
								: undefined}
							shown={card.candidate.evidenceViews}
							sources={card.sources ?? {}}
							{universeSlug}
							{locale}
							{headingLevel}
						/>
					{/if}
				{/if}
			{/key}
		</fieldset>
	{/if}
{/snippet}

{#snippet failure()}
	{#if decisions.failure}
		<Notice tone="danger" class={stack ? 'mb-2' : 'mt-2'} role="alert">
			{decisions.unsure ? decisions.failure : t.proposals.inline.failed(decisions.failure)}
		</Notice>
	{/if}
{/snippet}

<!-- The card's buttons in the queue: the same places for every kind of card. -->
{#snippet foot()}
	{#if !(raised && row && decides)}{@render failure()}{/if}
	{#if row && decides}
		<!-- While the GM writes, the buttons stand above the phone's keyboard. -->
		<div
			class={[
				'flex flex-wrap items-stretch gap-2',
				raised && 'fixed inset-x-3 z-40 rounded-surface bg-paper py-2'
			]}
			style:bottom={raised ? `${keyboard + 8}px` : undefined}
			data-foot
		>
			{#if raised && decisions.failure}<div class="w-full">{@render failure()}</div>{/if}
			{#if draft}
				<Button variant="secondary" class="min-h-12" onclick={() => decisions.cancelEdit()}>
					{t.proposals.queue.editCancel}
				</Button>
				<Button type="submit" form={editFormId} class="min-h-12 flex-1" busy={decisions.busy}>
					{t.proposals.queue.editSave}
				</Button>
			{:else if !open}
				<p class="flex flex-1 items-center text-body font-semibold text-ink-2" data-decided>
					{row.outcome === 'accepted'
						? t.proposals.diffCard.accepted
						: t.proposals.diffCard.rejected}
				</p>
				<Button
					variant="secondary"
					class="min-h-12"
					disabled={decisions.busy}
					onclick={() => void decisions.decide('undo')}
				>
					{t.proposals.queue.undo}
				</Button>
			{:else if row.card === 'undrafted'}
				<Button
					variant="secondary"
					class="min-h-12"
					disabled={drafting || decisions.busy}
					onclick={() => void decisions.decide('drop')}
				>
					{t.proposals.queue.drop}
				</Button>
				{#if aiEnabled && onDraft}
					<Button
						variant="lore"
						class="h-auto min-h-12 flex-1 whitespace-normal"
						busy={drafting}
						busyLabel={t.entry.review.drafting}
						onclick={() => onDraft(row!.id)}
					>
						{t.proposals.queue.draftLabel(1)}
						<Cost credits={draftPrice} what={messages(locale).credits.paid.draft} />
					</Button>
				{/if}
			{:else}
				<Button
					variant="secondary"
					class={['min-h-12 whitespace-normal max-sm:px-3', !acceptable && 'flex-1']}
					disabled={!card || decisions.busy}
					hint={KEYS.reject}
					onclick={() => void decisions.decide('reject')}
				>
					{words.reject}
				</Button>
				{#if editable}
					<Button
						variant="ghost"
						class="min-h-12 max-sm:px-3"
						disabled={decisions.busy}
						hint="E"
						onclick={() => decisions.startEdit(row!.id, editable!)}
					>
						{t.proposals.queue.edit}
					</Button>
				{/if}
				{#if acceptable}
					<Button
						class="h-auto min-h-12 flex-1 whitespace-normal"
						disabled={decisions.busy}
						hint={KEYS.accept}
						onclick={() => void decisions.decide('accept')}
					>
						{#if chosen > 0}
							<!-- A phone has room for the number, not the words. -->
							<span class="sm:hidden">{words.accept} +{chosen}</span>
							<span class="max-sm:hidden">{t.proposals.queue.acceptWith(chosen)}</span>
						{:else}
							{words.accept}
						{/if}
					</Button>
				{/if}
			{/if}
		</div>
	{/if}
{/snippet}

<!-- Once the queue is done only its line is left here, under the words that say so. -->
<div class={stack ? (finished ? 'shrink-0' : 'flex min-h-0 flex-1 flex-col') : undefined}>
	<!-- A press meant for the last card does nothing to the one that has taken its place. -->
	<div
		class={stack ? 'flex min-h-0 flex-1 flex-col' : undefined}
		onclickcapture={(event) => swallowEarlyClick(event, decisions.settled())}
	>
		{#if stack && row && can && !finished}
			<CardStack
				id={row.id}
				title={row.title ?? t.proposals.diffCard.newEntry}
				{behind}
				behindLabel={t.proposals.queue.behind(behind)}
				{frame}
				foot={decides ? foot : undefined}
				view={draft ? 'edit' : 'read'}
				leaving={decisions.leaving?.id === row.id ? decisions.leaving.side : null}
				returned={decisions.returned?.id === row.id ? decisions.returned.side : null}
				{can}
				{words}
				settled={() => !decisions.busy && !draft && decisions.settled()}
				onSwipe={(side) => void decisions.decide(side === 'right' ? 'accept' : 'reject')}
			>
				{#if card}
					{@render body()}
				{:else}
					<!-- The card is not here yet: its place is, with the name it goes by. -->
					<ProposalFrame decided={false} class="min-h-96" data-placeholder>
						<h2 class="font-serif text-title font-semibold text-ink">
							{row.title ?? t.proposals.diffCard.newEntry}
						</h2>
						<div aria-hidden="true" class="mt-6 space-y-3 motion-safe:animate-pulse">
							<div class="h-5 rounded-full bg-panel-2"></div>
							<div class="h-5 w-4/5 rounded-full bg-panel-2"></div>
							<div class="h-5 w-3/5 rounded-full bg-panel-2"></div>
						</div>
					</ProposalFrame>
				{/if}
			</CardStack>
		{:else if !stack}
			{@render body()}
		{/if}
	</div>

	<!-- Said only when the write takes long enough to be noticed: keys too are waiting. -->
	<p class="saving text-center text-meta font-semibold text-ink-2" role="status">
		{decisions.busy ? t.proposals.queue.saving : ''}
	</p>

	<!-- One line for what was just decided, and its way back. In the queue it holds its height,
	     so the card and its buttons never move. -->
	<div
		class={['flex items-center gap-2', stack ? 'h-14 shrink-0' : 'mt-2 flex-wrap']}
		data-done-line
		role="status"
	>
		{#if stack && asking !== null && asking === decisions.rejectChipsFor}
			<!-- The reasons in one row that scrolls sideways, so the line keeps its height. -->
			<div
				class="relative min-w-0 flex-1 overflow-x-auto"
				use:keyboardScrollable={t.proposals.rejectChips.prompt}
			>
				<div class="min-w-max py-1">
					<RejectChips onPick={(reason) => void decisions.pickReason(reason)} {locale} />
				</div>
			</div>
		{:else if decisions.last}
			{@const done = decisions.last}
			<!-- Small enough on a phone to say it whole in the line's height. -->
			<p class={['min-w-0 flex-1 text-body text-ink-2', stack && 'line-clamp-3 max-md:text-meta']}>
				{said(done)}
			</p>
			{#if stack && decisions.rejectChipsFor === done.id}
				<Button variant="ghost" size="sm" onclick={() => (asking = done.id)}>
					{t.proposals.rejectChips.prompt}
				</Button>
			{/if}
		{/if}
		{#if decisions.last && decisions.last.steps.length > 0}
			<Button
				variant="secondary"
				size="sm"
				disabled={decisions.busy}
				onclick={() => void decisions.undoLast()}
			>
				{t.proposals.queue.undo}
			</Button>
		{/if}
	</div>

	{#if !stack && decisions.rejectChipsFor && !finished}
		<div class="mt-2 rounded-lg bg-panel-2 px-3 py-2">
			<RejectChips onPick={(reason) => void decisions.pickReason(reason)} {locale} />
		</div>
	{/if}
</div>

{#if !stack || !row || finished}
	{@render failure()}
{/if}

<style>
	.saving:empty {
		display: none;
	}
	.saving {
		animation: appear 0s 300ms both;
	}
	@keyframes appear {
		from {
			visibility: hidden;
		}
	}
</style>
