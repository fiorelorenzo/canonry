<script lang="ts">
	/**
	 * #51: one proposal's diff (C4), evidence (C5) and decision (C6, C7). The focused card
	 * of the queue and of the entry's pane (`DecisionCard`).
	 */
	import { stripMentionSyntax, pointsAt } from '@canonry/lang';
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import CircleSlashIcon from '@lucide/svelte/icons/circle-slash';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { intervalSummary } from '#lib/components/entry/interval-summary.ts';
	import EvidencePopover from './EvidencePopover.svelte';
	import PredicateTraits from '#lib/components/relations/PredicateTraits.svelte';
	import { characteristicFlags, type PredicateCharacteristics } from '#lib/predicates.ts';
	import RejectChips from './RejectChips.svelte';
	import { shippedForkQuery } from './forkLink';
	import { shortChange } from './short-change.ts';
	import type { EvidenceCaveat, EvidenceView } from './evidence';
	import type { ProseDiff } from './proseDiff';

	interface DiffCandidateWaitingRelationView {
		fromName: string | null;
		toName: string | null;
		rationale: string;
		evidenceViews: EvidenceView[];
		evidenceCaveat: EvidenceCaveat | null;
	}

	/** The card's own mirror of `#lib/server/proposals.ts`'s `DiffCandidateRelationVocab` -
	 * set only for the three relation-type vocabulary kinds (issue #190, K1: reuse an
	 * existing type, widen one, or propose a brand new one), carrying every relation
	 * waiting on the answer with its own name pair and evidence, the same shape a plain
	 * `relation` proposal already renders below. */
	export interface DiffCandidateRelationVocabView {
		kind: 'relation_type_reuse' | 'relation_type_widen' | 'relation_type_new';
		/** #196: the existing type's catalogue key for reuse/widen, null for
		 * `relation_type_new` - see `#lib/server/proposals.ts`'s `RelationVocabCandidate`. */
		key: string | null;
		label: string;
		inverseLabel: string;
		cardinality: string | null;
		allowedFrom: string[];
		allowedTo: string[];
		/** LOR-1231: what the predicate is, and who wrote it (`origin`). */
		characteristics: PredicateCharacteristics;
		/** `relation_type_reuse` only: the label the model actually used. */
		proposedLabel: string | null;
		/** `relation_type_widen` only: the full pair accepting would add. */
		addFrom: string | null;
		addTo: string | null;
		relations: DiffCandidateWaitingRelationView[];
	}

	/** Issue #628: `RelationTypeNotAdmittedError`'s own fields, minus `proposalId` (this
	 * card already has the candidate's own `id`). Null until an accept has actually
	 * failed this way - the server load always sets it null, and the refused accept fills it
	 * in (`Decisions`). */
	export interface DiffCandidateNotAdmittedView {
		relationTypeId: string;
		typeLabel: string;
		/** Issue #648: `relation_type.key` (#195), so one of the shipped ten reads in the
		 * interface language here (#196) rather than as the English text the row stores. */
		typeKey: string;
		fromType: string;
		toType: string;
		addFrom: string | null;
		addTo: string | null;
		shipped: boolean;
	}

	export interface DiffCandidateView {
		id: string;
		kind: string;
		outcome: string;
		rationale: string;
		rejectReason: string | null;
		/** What an accept sends back, so that a card changed since is not accepted. */
		version?: number;
		targetName: string | null;
		targetType: string | null;
		gmOnly: boolean;
		targetSlug: string | null;
		relatedName: string | null;
		/** LOR-2002: what this new entry may be the same as. */
		sameAs?: { id: string; name: string; excerpt: string; path: string | null }[];
		/** Issue #613: the entries this relation waits on, by name, while they are still
		 * this import's own pending proposals. Empty for every other kind and for a
		 * relation whose ends are already canon. */
		waitingOnEntries: string[];
		relationLabel: string | null;
		/** #196: `relationType.key`, null for anything that is not a plain `relation`
		 * proposal - mirrors `relationLabel`'s own null case. */
		relationKey: string | null;
		/** Q1 (round twelve): the whole diff, every changed region with its context, as
		 * `proseDiff` derived it from the patch's `before` and `after`. */
		diff: ProseDiff;
		/** Sentences the draft keeps under the entry's secrets can be written in the open
		 * (LOR-1979). */
		openable?: boolean;
		/** LOR-2085: sentences that may give the plot away, in the open text. */
		plot?: string[];
		evidenceViews: EvidenceView[];
		evidenceCaveat: EvidenceCaveat | null;
		relationVocab: DiffCandidateRelationVocabView | null;
		/** LOR-1313, guardrail 2: `proposal.origin`, who produced this ('loremaster', 'import',
		 * 'session', 'mcp:<client name>', 'gm'). */
		origin: string;
		/** The GM rewrote what the card writes (LOR-2258). */
		edited?: boolean;
		ownText?: boolean;
		sourceSkipped?: boolean;
		/** A change to the mentions of a deleted entry (LOR-1319): the card asks which of two. */
		mention?: {
			deletedName: string;
			sentences: string[];
			linked: boolean;
			elsewhere: string | null;
		} | null;
		/** What the entry says now, when it has moved on from what a pending update was drafted
		 * against: accepting is off. */
		currentText: string | null;
		/** The new name and the other names an accept would give or take away. */
		names?: {
			renamed: { from: string; to: string } | null;
			added: string[];
			removed: string[];
		} | null;
		/** A `value_claim`'s value, the object of the claim an accept writes. */
		valueClaim: { value: string | number | boolean; lang: string | null } | null;
		/** A `relation` card that ends a tie rather than adding one (LOR-2172). */
		endsTie?: boolean;
		/** What a proposed claim says about when: session ordinals and the in-world date. */
		timing: { validFrom: number | null; validTo: number | null; validLabel: string | null } | null;
		/** Issue #628: optional so nothing else that structurally satisfies this interface
		 * has to be touched - see this file's own doc comment on
		 * `DiffCandidateNotAdmittedView`. */
		notAdmitted?: DiffCandidateNotAdmittedView | null;
	}

	// eslint-disable-next-line svelte/no-unused-props -- `version` is read by the surfaces that accept
	let {
		candidate,
		universeSlug,
		showRejectChips = false,
		locale,
		headingLevel,
		onAccept,
		onReject,
		onRejectReason,
		onUndo,
		onWidenAndAccept,
		onRemoveSentences,
		onSameAs,
		onOpenKept,
		onSettlePlot,
		onlyYou = false,
		onOnlyYou,
		keys,
		sentence,
		why,
		footless = false,
		entryText

		/** True right after this card's own reject fired - C7's chip picker appears here,
		 * not blocking the queue (see `Decisions.decide`). */
		/** Issue #526: the page around this card decides how deep its own title nests,
		 * because two callers put it at different depths - `h2` directly under a page's
		 * own `h1` (the queue's card), `h3` in the entry's pane under its own heading
		 * No default: a hardcoded
		 * level was only ever right for whichever caller last touched this file, and #526
		 * is exactly that drift made visible. */
		/** Issue #453: all four are absent on a proposal settled before
		 * the queue was opened on it, as a revision's own history link does -
		 * guardrail 3 wants that proposal's evidence readable there, not a second decision
		 * surface days after the first one already settled it. Every existing caller
		 * (`DecisionCard`) still passes all four. */
		/** Issue #628: the button that names both effects - widen the type, then accept
		 * the relation. Only `DecisionCard` wires this: the read-only settled page
		 * above has no accept to fail in the first place, so it never has a candidate
		 * carrying `notAdmitted`. */
	}: {
		candidate: DiffCandidateView;
		universeSlug: string;
		showRejectChips?: boolean;
		locale: Locale;
		headingLevel: 2 | 3;
		onAccept?: () => void;
		onReject?: () => void;
		onRejectReason?: (reason: string) => void;
		onUndo?: () => void;
		onWidenAndAccept?: () => void;
		/** The second accept of a change to a deleted entry's mentions; `onAccept` keeps the name. */
		onRemoveSentences?: () => void;
		/** LOR-2002: the GM says this new entry is one of `candidate.sameAs`. */
		onSameAs?: (id: string) => void;
		/** LOR-1979: writes the passages this draft keeps under the entry's secrets in the open. */
		onOpenKept?: () => void;
		/** LOR-2085: keeps the marked sentences from players, or leaves them and marks them no more. */
		onSettlePlot?: (choice: 'keep' | 'show') => void;
		/** LOR-1895: whether accepting keeps the link to the GM, and the tick that says so. */
		onlyYou?: boolean;
		onOnlyYou?: (value: boolean) => void;
		/** The keys that accept and reject this card, shown on its buttons. Only the card a
		 * keyboard queue is pointed at has them. */
		keys?: { accept: string; reject: string };
		/** LOR-1594 (guardrail 3): the sentence behind the change, shown in the open beside the
		 * decision, where the caller has one (the entry's own pane). */
		sentence?: { quote: string; cite: string; entryName?: string; entryId?: string };
		/** LV6: the queue's card says why in the open, with the way to each source entry. */
		why?: { sources: Record<string, string> };
		/** The surface draws accept, reject and undo itself, outside the card's scroll. */
		footless?: boolean;
		/** What the entry an update changes says now. */
		entryText?: string;
	} = $props();

	const openEntry = (
		id: string | undefined,
		name: string
	): { href: string; label: string } | null => {
		const slug = id ? why?.sources[id] : undefined;
		return slug
			? {
					href: resolve(`w/${universeSlug}/e/${slug}`),
					label: messages(locale).entry.audit.open(name)
				}
			: null;
	};
	const sentenceSource = $derived(
		sentence?.entryName ? openEntry(sentence.entryId, sentence.entryName) : null
	);
	const opensView = (view: EvidenceView) =>
		view.reason.kind === 'entryQuote'
			? openEntry(view.reason.entityId, view.reason.entryName)
			: null;

	let t = $derived(messages(locale).proposals);
	let tp = $derived(messages(locale).plot);
	// An entity kind named on this card is a shipped one (the bundle's word) or one of the
	// world's own (its label, LOR-1230): the catalogue answers for both.
	const kinds = getKindCatalogue();
	const kindLabel = (key: string): string => kinds().label(key, t.diffCard.entityTypeLabel);

	/** Issue #672: the two block headings inside a vocabulary card sit one level under the
	 * card's own title, so they follow `headingLevel` rather than being fixed. They were
	 * `h4` from #190 until now, which was right only when the card itself rendered at `h3`
	 * (the inbox, whose groups have headings) and skipped a level everywhere the card
	 * renders at `h2` - the import review queue, the plan route and the entry region -
	 * where axe reported `heading-order` once per question on screen. Derived rather than a
	 * second prop: the level is fully determined by the card's own, so a caller cannot
	 * state it wrong, and it cannot drift from the title above it. */
	let blockHeadingLevel = $derived(headingLevel + 1);

	// #196 (decision L1): the shipped ten's words come from the catalogue, keyed on
	// `relationType.key`; a universe's own type has no entry and `?? candidate.relationLabel`/
	// `?? candidate.relationVocab.label` falls back to the stored text exactly as authored.
	let relationTypeLabel = $derived(messages(locale).relationTypeLabel);
	let vocabPair = $derived(
		candidate.relationVocab?.key ? relationTypeLabel(candidate.relationVocab.key) : undefined
	);
	let vocabLabel = $derived(vocabPair?.label ?? candidate.relationVocab?.label ?? '');
	let vocabInverseLabel = $derived(
		vocabPair?.inverseLabel ?? candidate.relationVocab?.inverseLabel ?? ''
	);

	let relationLabel = $derived(
		(candidate.relationKey ? relationTypeLabel(candidate.relationKey)?.label : undefined) ??
			candidate.relationLabel
	);

	/** No model wrote this: a predicate the GM typed (LOR-1231), a note they took at the table,
	 * or a card they rewrote. It is not the Loremaster's, so nothing on it is dashed amber (RD3). */
	let writtenByGm = $derived(candidate.origin === 'gm' || candidate.ownText === true);

	// RD3: what the Loremaster proposes is dashed amber while it waits, the GM's own is a
	// plain solid line; either is drawn solid once accepted and keeps no line once turned down.
	/** The sentences this card marks; a decided card marks nothing. */
	let marked = $derived(candidate.outcome === 'pending' ? (candidate.plot ?? []) : []);
	/** A short change to an entry is drawn as the old sentence over the new one (LV6). */
	const short = $derived(
		why && candidate.kind === 'update' && candidate.outcome === 'pending' && marked.length === 0
			? shortChange(candidate.diff)
			: null
	);
	let changeBar = $derived(
		candidate.outcome === 'pending'
			? writtenByGm
				? 'border-line-2'
				: 'border-dashed border-lore-line'
			: candidate.outcome === 'accepted'
				? 'border-ink'
				: 'border-transparent'
	);
	let added = $derived(
		candidate.outcome === 'pending'
			? writtenByGm
				? // Weight marks the GM's words inside an entry; a whole new one needs none.
					candidate.kind === 'update'
					? 'font-semibold text-ink'
					: 'text-ink'
				: 'line-proposed text-ink'
			: candidate.outcome === 'accepted'
				? 'text-ink underline decoration-1 underline-offset-4'
				: 'text-ink'
	);
	let predicateT = $derived(messages(locale).universe.relations.predicate);
	/** What the proposed predicate is besides its words; nothing to say for a plain one. */
	let hasTraits = $derived.by(() => {
		const value = candidate.relationVocab?.characteristics;
		if (!value) return false;
		return (
			characteristicFlags(value).length > 0 ||
			value.inverse?.kind === 'other' ||
			value.objectKind === 'literal'
		);
	});
	/** A change that only adds at the end: the queue shows what the entry says and what follows
	 * it, not the added words alone. */
	let appended = $derived.by(() => {
		if (!entryText || candidate.outcome !== 'pending' || marked.length > 0) return null;
		const rows = candidate.diff.rows;
		const first = rows.findIndex((row) => row.kind === 'added');
		if (first < 0 || !rows.slice(first).every((row) => row.kind === 'added')) return null;
		if (!rows.slice(0, first).every((row) => row.kind === 'kept' || row.kind === 'gap')) {
			return null;
		}
		return rows.slice(first).flatMap((row) => (row.kind === 'added' ? [row] : []));
	});
	/** LOR-1313: who produced this, said where a GM looks first. Null for the GM's own. */
	let originLabel = $derived(t.diffCard.originLabel(candidate.origin));
	/** "from session 3 until session 5 \u00b7 the third winter", or null for a claim that says nothing about when. */
	let when = $derived(
		candidate.timing ? intervalSummary(messages(locale).entry.relations, candidate.timing) : null
	);

	/** Issue #648: the relation settings, opened on the shipped type this accept refused and
	 * the ends it needs. `resolve` types the route and takes no query of its own, so the
	 * pair comes from `shippedForkQuery` - which lives in its own module rather than here,
	 * see that file for why - and `addFrom`/`addTo` are omitted rather than sent empty when
	 * only one end is short. The catalogue route (`/w/[universe]/settings/relations`)
	 * reads them back as the pair to pre-check and validates
	 * each against the entity-type enum. */
	function shippedForkHref(notAdmitted: DiffCandidateNotAdmittedView): string {
		return `${resolve(`w/${universeSlug}/settings/relations`)}${shippedForkQuery(notAdmitted)}`;
	}

	/** C5's popover hangs off the first changed row, as it did off the first changed
	 * sentence before Q1: one popover per proposal, on the evidence's own first claim,
	 * rather than one per region repeating the same sources. */
	let firstChangedRow = $derived(
		candidate.diff.rows.findIndex((row) => row.kind !== 'gap' && row.kind !== 'kept')
	);

	/** The block a row is the first of, whose label goes above it. */
	let lastMarked = $derived(
		candidate.diff.rows.findLastIndex(
			(row) =>
				row.kind !== 'gap' &&
				row.kind !== 'removed' &&
				!row.heading &&
				!row.secret &&
				pointsAt(row.text, marked)
		)
	);
	/** Every row of a kept passage is tinted, so where it ends shows: open text may follow it. */
	const KEPT_ROW = 'bg-panel-2';

	const opensBlock = (at: number) => {
		const row = candidate.diff.rows[at]!;
		const previous = candidate.diff.rows[at - 1];
		if (row.kind === 'gap' || !row.secret) return null;
		return previous && previous.kind !== 'gap' && previous.secret === row.secret
			? null
			: row.secret;
	};

	let title = $derived(
		candidate.relationVocab
			? `${vocabLabel} / ${vocabInverseLabel}`
			: candidate.kind === 'relation'
				? `${candidate.targetName ?? '?'} \u2192 ${candidate.relatedName ?? '?'}`
				: candidate.kind === 'value_claim'
					? (candidate.targetName ?? '?')
					: (candidate.targetName ?? t.diffCard.newEntry)
	);

	/** Cross product of the two admitted-type arrays, translated and joined - the same
	 * "character -> character, place -> character" shape `relationVocab.admitsCurrently`/
	 * `newAdmits` wrap into a full sentence (issue #190, K1). Structured input, formatted
	 * sentence out, same split every other localized string in this card keeps. */
	function pairsLabel(allowedFrom: string[], allowedTo: string[]): string {
		const pairs: string[] = [];
		for (const from of allowedFrom) {
			for (const to of allowedTo) {
				pairs.push(`${kindLabel(from)} \u2192 ${kindLabel(to)}`);
			}
		}
		return pairs.join(', ');
	}
</script>

<ProposalFrame
	decided={candidate.outcome !== 'pending'}
	byGm={writtenByGm}
	data-proposal-id={candidate.id}
>
	<header class="mb-2 flex flex-wrap items-start justify-between gap-3">
		<div class="min-w-0 flex-1 basis-40">
			{#if candidate.targetSlug}
				<a
					href={resolve(`w/${universeSlug}/e/${candidate.targetSlug}`)}
					class="font-serif text-title font-semibold text-ink hover:underline"
					target="_blank"
				>
					{title}
				</a>
			{:else}
				<svelte:element
					this={`h${headingLevel}`}
					class="font-serif text-title font-semibold text-ink"
				>
					{title}
				</svelte:element>
			{/if}
			<p class="mt-0.5 flex flex-wrap items-center gap-2 text-meta text-muted">
				<!-- The queue's list already says new and where from: the card says the kind. -->
				{#if !footless || !candidate.targetType}
					<Badge>
						{candidate.mention ? t.diffCard.mention.badge : t.diffCard.kindLabel(candidate.kind)}
					</Badge>
				{/if}
				{#if candidate.edited}
					<Badge data-edited>{t.diffCard.edited}</Badge>
				{/if}
				{#if originLabel && (!footless || candidate.origin.startsWith('mcp:'))}
					<!-- LOR-1313, guardrail 2 over MCP: who wrote this is the first thing a GM reads
					     about a proposal, so it sits beside the kind and not in the evidence. The client
					     name is the assistant's own word, shown as it gave it. -->
					<Badge data-origin={candidate.origin}>{originLabel}</Badge>
				{/if}
				{#if candidate.targetType}
					<Badge>
						<KindSymbol kind={kinds().root(candidate.targetType)} size="sm" />
						{kindLabel(candidate.targetType)}
					</Badge>
				{/if}
				{#if candidate.gmOnly}
					<Badge>{t.diffCard.gmOnly}</Badge>
				{/if}
				{#if candidate.relationVocab && candidate.relationVocab.relations.length > 0}
					<!-- Issue #638: 102 of a first import's 130 vocabulary questions unblock one
					     relation and three of them carry 36, so what a GM needs while triaging is
					     the number, next to the kind rather than only as the heading over the
					     waiting list further down the card. -->
					<Badge>{t.relationVocab.unblocks(candidate.relationVocab.relations.length)}</Badge>
				{/if}
				{#if candidate.relationLabel && !candidate.relationVocab && !footless}
					<span>{relationLabel}</span>
				{/if}
				<!-- A link type's stored reason is the importer's English: the card says why below, in
				     the reader's language, and shows a GM's own reason there as theirs. -->
				{#if !candidate.relationVocab && !(footless && (sentence || candidate.evidenceViews.length > 0))}
					<span>{candidate.rationale}</span>
				{/if}
			</p>
		</div>
		{#if candidate.outcome === 'accepted'}
			<Badge variant="ok">{t.diffCard.accepted}</Badge>
		{:else if candidate.outcome === 'rejected'}
			<Badge variant="danger">
				{t.diffCard.rejected}{candidate.rejectReason
					? ` \u00b7 ${t.diffCard.rejectReasonLabel(candidate.rejectReason)}`
					: ''}
			</Badge>
		{:else if candidate.outcome === 'superseded' && candidate.rejectReason === 'endpoint_rejected'}
			<!-- Issue #613: a relation whose entry the GM rejected. It is settled, and it says
			     so, because the alternative was a row sitting pending forever against an entry
			     that is never coming. Not the danger treatment: the GM rejected the entry, not
			     this, and nothing here failed. -->
			<Badge icon={CircleSlashIcon}>{t.diffCard.supersededEndpoint}</Badge>
		{:else if candidate.outcome === 'superseded' && candidate.rejectReason === 'source_changed'}
			<Badge icon={CircleSlashIcon}>{t.diffCard.supersededSource}</Badge>
		{:else if candidate.outcome === 'superseded' && candidate.rejectReason === 'name_taken'}
			<Badge icon={CircleSlashIcon}>{t.diffCard.supersededName}</Badge>
		{:else if candidate.outcome === 'superseded' && candidate.rejectReason === 'same_as'}
			<Badge variant="ok">{t.diffCard.sameAs.joined}</Badge>
		{/if}
	</header>

	{#if candidate.sourceSkipped && candidate.outcome === 'pending'}
		<p class="mb-3 text-meta text-warn" role="status" data-source-skipped>
			{t.diffCard.sourceSkipped}
		</p>
	{/if}

	{#if candidate.names}
		<ul class="mb-3 space-y-1 text-body text-ink" data-names>
			{#if candidate.names.renamed}
				<li>
					{t.diffCard.renamed(candidate.names.renamed.from, candidate.names.renamed.to)}
				</li>
			{/if}
			{#if candidate.names.added.length > 0}
				<li>{t.diffCard.namesAdded(candidate.names.added.join(', '))}</li>
			{/if}
			{#if candidate.names.removed.length > 0}
				<li>{t.diffCard.namesRemoved(candidate.names.removed.join(', '))}</li>
			{/if}
		</ul>
	{/if}

	{#if candidate.mention}
		{@const mention = candidate.mention}
		<div class="mb-3 max-w-measure text-body text-ink-2" data-mention>
			{#if candidate.outcome === 'pending' && !mention.linked && mention.sentences.length === 0}
				<p>{t.diffCard.mention.gone(mention.deletedName)}</p>
			{:else}
				<p class="mb-2">{t.diffCard.mention.intro(mention.deletedName)}</p>
				<!-- Guardrail 3: the sentences a removal would take, in the open. -->
				{#each mention.sentences as quote, i (i)}
					<div class="mb-2">
						<EvidenceQuote {quote}>{t.diffCard.mention.cite(title)}</EvidenceQuote>
					</div>
				{/each}
				{#if candidate.outcome === 'pending'}
					<p>{t.diffCard.mention.choice(mention.sentences.length)}</p>
					{#if mention.elsewhere}
						<p class="mt-2">{t.diffCard.mention.shared(mention.elsewhere)}</p>
					{/if}
				{/if}
			{/if}
		</div>
	{:else if candidate.relationVocab}
		{@const vocab = candidate.relationVocab}
		<div class="mb-3 max-w-measure text-body text-ink-2">
			<svelte:element
				this={`h${blockHeadingLevel}`}
				class="mb-1 text-meta font-semibold text-ink-2"
			>
				{vocab.kind === 'relation_type_reuse'
					? t.relationVocab.reuseHeading
					: vocab.kind === 'relation_type_widen'
						? t.relationVocab.widenHeading
						: t.relationVocab.newHeading}
			</svelte:element>
			<p class="mb-2">
				{vocab.kind === 'relation_type_reuse'
					? t.relationVocab.askReuse
					: vocab.kind === 'relation_type_widen'
						? t.relationVocab.askWiden
						: t.relationVocab.askNew}
			</p>
			<!-- What the proposal would change the vocabulary to, on the sunk ground: the card's
				own frame already says it is proposed. -->
			<div class="rounded-md bg-panel-2 px-3 py-2">
				{#if vocab.kind === 'relation_type_reuse'}
					<p class="text-ink">{t.relationVocab.reuseType(vocabLabel, vocabInverseLabel)}</p>
					{#if vocab.proposedLabel}
						<p class="mt-1 text-meta text-ink-2">
							"{vocab.proposedLabel}" &rarr; "{vocabLabel}"
						</p>
					{/if}
				{:else}
					<p class="font-semibold text-ink">{vocabLabel} / {vocabInverseLabel}</p>
				{/if}
				{#if vocab.kind === 'relation_type_widen'}
					<p class="mt-1">
						{t.relationVocab.admitsCurrently(pairsLabel(vocab.allowedFrom, vocab.allowedTo))}
					</p>
					{#if vocab.addFrom && vocab.addTo}
						<p class="mt-1 text-ink">
							{t.relationVocab.widensTo(kindLabel(vocab.addFrom), kindLabel(vocab.addTo))}
						</p>
					{/if}
				{:else if vocab.kind === 'relation_type_new'}
					<p class="mt-1">
						{#if vocab.characteristics.objectKind === 'literal' && vocab.characteristics.valueType}
							{predicateT.literalSummary(
								predicateT.valueType[vocab.characteristics.valueType],
								vocab.allowedFrom.map((key) => kindLabel(key)).join(', '),
								null
							)}
						{:else}
							{t.relationVocab.newAdmits(pairsLabel(vocab.allowedFrom, vocab.allowedTo))}
						{/if}
					</p>
				{/if}
				{#if hasTraits}
					<div class="mt-2">
						<PredicateTraits
							value={vocab.characteristics}
							t={predicateT}
							label={predicateT.traitsLabel(vocabLabel)}
						/>
					</div>
				{/if}
			</div>
			{#if writtenByGm}
				<!-- Guardrail 3 for a predicate nobody's model proposed: who wrote it, and why. -->
				<p class="mt-2 text-meta text-ink-2">{t.relationVocab.writtenByYou}</p>
				{#if candidate.rationale}
					<p class="mt-1">
						<span class="text-meta font-semibold text-ink-2">
							{t.relationVocab.yourReason}
						</span>
						<span class="ml-1 text-ink">{candidate.rationale}</span>
					</p>
				{/if}
			{/if}
		</div>

		{#if vocab.relations.length > 0}
			<div class="mb-3">
				<svelte:element
					this={`h${blockHeadingLevel}`}
					class="mb-1.5 text-meta font-semibold text-ink-2"
				>
					{t.relationVocab.waitingCount(vocab.relations.length)}
				</svelte:element>
				<ul class="space-y-1.5">
					{#each vocab.relations as relation, i (i)}
						<li class="rounded-md bg-panel-2 px-3 py-2 text-body text-ink-2">
							<span class="font-semibold text-ink">{relation.fromName ?? '?'}</span>
							<!-- T4 (round fifteen, #431): the type name is wording the model proposed, but
							it no longer wears the copilot's hue - the card already says "not accepted"
							with its frame and its Accept/Reject. -->
							<span class="mx-1">{vocabLabel}</span>
							<span class="font-semibold text-ink">{relation.toName ?? '?'}</span>
							{#if relation.evidenceViews.length > 0}
								<EvidencePopover
									inline={why !== undefined}
									opens={opensView}
									views={relation.evidenceViews}
									caveat={relation.evidenceCaveat}
									{locale}
								/>
							{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	{:else if candidate.kind === 'relation'}
		<p class="mb-3 rounded-md bg-panel-2 px-3 py-2 text-body text-ink-2">
			{#if candidate.endsTie}
				<span class="mb-1 block text-meta font-semibold text-warn">{t.diffCard.endTie}</span>
			{/if}
			<span class="font-semibold text-ink">{candidate.targetName}</span>
			<!-- T4 (round fifteen, #431): as above, no copilot hue on the relation's own
				label - the card's frame already says this is the proposal. -->
			<span class="mx-1">{relationLabel}</span>
			<span class="font-semibold text-ink">{candidate.relatedName}</span>
			{#if when}
				<span class="ml-1 text-meta text-ink-2">({when})</span>
			{/if}
			{#if !why && candidate.evidenceViews.length > 0}
				<EvidencePopover
					views={candidate.evidenceViews}
					caveat={candidate.evidenceCaveat}
					{locale}
				/>
			{/if}
		</p>
	{:else if candidate.kind === 'value_claim'}
		<!-- LOR-1313: the claim with no second entry: a value. Same box as a relation's, with
		     the value in quotes because it is the words the claim would say. -->
		<p class="mb-3 rounded-md bg-panel-2 px-3 py-2 text-body text-ink-2">
			<span class="font-semibold text-ink">{candidate.targetName}</span>
			<span class="mx-1">{relationLabel}</span>
			{#if candidate.valueClaim}
				<span class="font-semibold text-ink" lang={candidate.valueClaim.lang ?? undefined}>
					{t.diffCard.valueClaimValue(String(candidate.valueClaim.value))}
				</span>
			{/if}
			{#if when}
				<span class="ml-1 text-meta text-ink-2">({when})</span>
			{/if}
			{#if !why && candidate.evidenceViews.length > 0}
				<EvidencePopover
					views={candidate.evidenceViews}
					caveat={candidate.evidenceCaveat}
					{locale}
				/>
			{/if}
		</p>
	{:else if appended}
		<div class="mb-3 max-w-measure space-y-4" data-appended>
			<div class="rounded-md bg-panel-2 px-4 py-3">
				<p class="text-meta font-semibold text-ink-2">{t.queue.before}</p>
				<p class="font-serif text-prose whitespace-pre-wrap text-ink-2">{entryText}</p>
			</div>
			<div class={['border-l-2 py-1 pr-2 pl-4', changeBar]}>
				<p class="text-meta font-semibold text-ink-2">{t.queue.appended}</p>
				<div class="font-serif text-prose text-ink" data-change>
					{#each appended as row, i (i)}
						<p class="mb-1.5"><span class={added}>{row.text}</span></p>
					{/each}
				</div>
			</div>
		</div>
	{:else if short}
		<div class="mb-3 max-w-measure space-y-4" data-short-change>
			{#each short as change, i (i)}
				<div class="space-y-2">
					{#if change.before}
						<div class="rounded-md bg-panel-2 px-4 py-3">
							<p class="text-meta font-semibold text-ink-2">{t.queue.before}</p>
							<p class="font-serif text-prose text-ink-2">
								{#each change.before as run, r (r)}<span
										class={run.changed ? 'line-through decoration-[1.5px]' : ''}
									>
										{r > 0 ? ' ' : ''}{run.text}
									</span>{/each}
							</p>
						</div>
					{/if}
					{#if change.after}
						<div class={['border-l-2 py-1 pr-2 pl-4', changeBar]}>
							<p class="text-meta font-semibold text-ink-2">{t.queue.after}</p>
							<p class="font-serif text-prose text-ink" data-change>
								{#each change.after as run, r (r)}<span class={run.changed ? added : ''}>
										{r > 0 ? ' ' : ''}{run.text}
									</span>{/each}
							</p>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{:else if candidate.diff.rows.length > 0}
		<!-- Q1 (round twelve, docs/design/DECISIONS.md): C4's toggle is repealed, so every
		     changed region is here at once with the unchanged sentences around it, and
		     comparing is reading rather than remembering. `proseDiff` decided what a region
		     is and what context it keeps; this only paints it.

		     RD3: what is proposed is dashed amber, colour and line together. A changed row
		     carries the dashed bar; added words are underlined with the proposed line, removed
		     words are struck through in --color-muted, and a screen reader is told in words.
		     Once decided the amber goes: an accepted change is drawn solid, a rejected one
		     carries no line at all. -->
		<div class="mb-3 max-w-measure font-serif text-prose text-ink-2" data-change>
			{#if candidate.diff.regions > 1}
				<!-- `text-muted` is 4.13:1 on this card at 11px, so these two labels take
				     `text-ink-2` (9.63:1 light, 9.54:1 dark) rather than adding a fresh AA
				     failure to the ten this palette already has at muted. -->
				<p class="mb-2 font-mono text-meta text-ink-2">
					{t.diffCard.changedRegions(candidate.diff.regions)}
				</p>
			{/if}
			{#each candidate.diff.rows as row, i (i)}
				{@const block = opensBlock(i)}
				{#if block}
					<p
						class="mt-2 bg-panel-2 pt-1 pb-1.5 pl-3 font-sans text-meta font-semibold text-ink-2"
						data-kept={block}
					>
						{t.diffCard.keptPassage(block)}
					</p>
				{/if}
				{#if row.kind === 'gap'}
					<p class="my-2 flex items-center gap-2 pl-3 font-mono text-meta text-ink-2">
						<span aria-hidden="true" class="h-px w-4 bg-line-2"></span>
						{t.diffCard.unchangedUnits(row.units)}
					</p>
				{:else if row.kind === 'kept'}
					<p
						class={['mb-1.5 border-l-2 border-transparent pl-3', row.secret && KEPT_ROW]}
						class:font-semibold={row.heading}
						class:text-ink={row.heading}
					>
						{row.text}
					</p>
				{:else}
					<p
						class={['mb-1.5 border-l-2 py-0.5 pr-2 pl-3', changeBar, row.secret && KEPT_ROW]}
						class:font-semibold={row.heading}
					>
						<!-- Removal and addition are carried by strikethrough and by weight, so the
					     one reader who gets neither is the one using a screen reader: this says
					     it in words. -->
						<!-- The trailing space is an entity because a mustache holding a string
					     literal is a lint error, and without it a screen reader runs the label
					     into the sentence. -->
						<span class="sr-only">
							{row.kind === 'removed'
								? t.diffCard.removedLabel
								: row.kind === 'added'
									? t.diffCard.addedLabel
									: t.diffCard.changedLabel}&#32;
						</span>
						{#if row.kind === 'removed'}
							<span class="text-muted line-through decoration-[1.5px]">
								{row.text}
							</span>
						{:else if row.kind === 'added'}
							<span class={added}>{row.text}</span>
						{:else}
							<!-- The words inside a reworded sentence, in the order it reads: what
						     leaves is struck where it stood, what arrives is bold, and the words
						     that survive carry neither. -->
							{#each row.spans as span, s (s)}
								<!-- The space between two runs is written here rather than left to the
							     markup: whitespace between sibling blocks does not survive into the
							     rendered text, which is how "kept bywhoever is" happens. -->
								{#if span.kind === 'kept'}
									<span>{s > 0 ? ' ' : ''}{span.text}</span>
								{:else if span.kind === 'removed'}
									<span class="text-muted line-through decoration-[1.5px]">
										{s > 0 ? ' ' : ''}{span.text}
									</span>
								{:else}
									<span class={added}>{s > 0 ? ' ' : ''}{span.text}</span>
								{/if}
							{/each}
						{/if}
						{#if !why && candidate.evidenceViews.length > 0 && i === firstChangedRow}
							<EvidencePopover
								views={candidate.evidenceViews}
								caveat={candidate.evidenceCaveat}
								{locale}
							/>
						{/if}
					</p>
				{/if}
				{#if row.kind !== 'gap' && row.kind !== 'removed' && !row.heading && !row.secret && pointsAt(row.text, marked)}
					<!-- In the queue the question stands once, under the last marked sentence. -->
					<div class="-mt-1 mb-3 pl-3 font-sans text-meta font-semibold text-warn" data-plot>
						<p>{footless && i === lastMarked ? tp.note(marked.length) : tp.mark}</p>
						{#if footless && i === lastMarked && onSettlePlot}
							<div class="mt-1 flex flex-wrap gap-2">
								<Button variant="secondary" size="sm" onclick={() => onSettlePlot('keep')}>
									{tp.keep(marked.length)}
								</Button>
								<Button variant="ghost" size="sm" onclick={() => onSettlePlot('show')}>
									{tp.show(marked.length)}
								</Button>
							</div>
						{/if}
					</div>
				{/if}
			{/each}
		</div>
	{/if}

	{#if candidate.openable && onOpenKept && candidate.outcome === 'pending'}
		<div class="mb-3 max-w-measure">
			<p class="mb-2 text-meta text-ink-2">{t.diffCard.openKeptNote}</p>
			<Button
				variant="secondary"
				class="h-auto min-h-11 whitespace-normal sm:min-h-10"
				onclick={onOpenKept}
			>
				{t.diffCard.openKept}
			</Button>
		</div>
	{/if}

	<!-- Where no sentence carries the question (a heading, say) it is asked here. -->
	{#if marked.length > 0 && onSettlePlot && (!footless || lastMarked < 0)}
		<Notice tone="warn" class="mb-3 max-w-measure">
			<p>{tp.note(marked.length)}</p>
			<div class="mt-2 flex flex-wrap gap-2">
				<Button
					variant="secondary"
					class="h-auto min-h-11 whitespace-normal sm:min-h-10"
					onclick={() => onSettlePlot('keep')}
				>
					{tp.keep(marked.length)}
				</Button>
				<Button
					variant="ghost"
					class="h-auto min-h-11 whitespace-normal sm:min-h-10"
					onclick={() => onSettlePlot('show')}
				>
					{tp.show(marked.length)}
				</Button>
			</div>
		</Notice>
	{/if}

	{#if candidate.waitingOnEntries.length > 0 && candidate.outcome === 'pending'}
		<!-- Issue #613: this relation names an entry the same import is still proposing, so
		     accepting it now would be refused by `acceptProposal`. Saying which entry, and
		     withholding Accept rather than leaving a button that errors, is what makes the
		     ordering readable instead of a wall a GM walks into. Reject stays available: a
		     link the GM does not want is still a decision they can take now. -->
		<Notice class="mb-3">
			{t.diffCard.waitingOnEntries(candidate.waitingOnEntries.join(', '))}
		</Notice>
	{/if}

	{#if candidate.currentText !== null && candidate.outcome === 'pending'}
		<!-- LOR-1689: a draft is a whole body written against the one the entry had. The entry has
		     changed since in a passage the draft rewrites, so accepting would write over it and the
		     accept refuses; saying so, showing what the entry says now and withholding Accept (as for
		     an entry still waiting) keeps this from being a button that fails. Reject stays. -->
		<Notice class="mb-3">
			<p>{t.diffCard.movedOn}</p>
			<!-- Folded rather than scrolled: a scroll box here would need a name and a tab stop. -->
			<details class="mt-2">
				<summary class="cursor-pointer text-meta font-medium text-ink-2">
					{t.diffCard.currentText}
				</summary>
				<p class="mt-1 font-serif whitespace-pre-wrap" data-current-text>
					{stripMentionSyntax(candidate.currentText)}
				</p>
			</details>
		</Notice>
	{/if}

	{#if candidate.notAdmitted && candidate.outcome === 'pending'}
		{@const notAdmitted = candidate.notAdmitted}
		{@const notAdmittedLabel =
			relationTypeLabel(notAdmitted.typeKey)?.label ?? notAdmitted.typeLabel}
		<!-- Issue #628: #191's admission check runs against the real endpoint types at
		     accept time, the first moment they are known - propose time (packages/copilot,
		     packages/import) only ever guesses. This is that check's refusal, reached from
		     a refused accept (`Decisions.decide`), in the same
		     visual family as the waitingOnEntries notice above: something still has to be
		     resolved before this link can be accepted, not a red error. -->
		<Notice class="mb-3">
			{t.diffCard.notAdmittedNotice(
				notAdmittedLabel,
				kindLabel(notAdmitted.fromType),
				kindLabel(notAdmitted.toType)
			)}
			{#if notAdmitted.shipped}
				<!-- Issue #648: the link carries the type the accept refused and the ends it
				     needs, so the relation settings open on the question rather than making the
				     GM re-derive it from a page of ten types. Still a link and not a button:
				     forking one of the shipped ten is a decision about this universe's own
				     vocabulary, and it belongs where the GM's other vocabulary decisions are
				     taken, not as a way past an error in the queue. -->
				{t.diffCard.notAdmittedShipped(notAdmittedLabel)}
				<InlineLink href={shippedForkHref(notAdmitted)}>
					{t.diffCard.notAdmittedShippedLink}
				</InlineLink>
			{/if}
		</Notice>
	{/if}

	{#if why && !candidate.mention && !candidate.relationVocab && (sentence || candidate.evidenceViews.length > 0)}
		<section class="mb-4 max-w-measure" data-why>
			{#if sentence}
				<div class="mb-2">
					<EvidenceQuote quote={sentence.quote}>{sentence.cite}</EvidenceQuote>
					{#if sentenceSource}
						{@const way = sentenceSource}
						<InlineLink href={way.href}>{way.label}</InlineLink>
					{/if}
				</div>
			{/if}
			<EvidencePopover
				inline
				views={candidate.evidenceViews}
				caveat={candidate.evidenceCaveat}
				opens={opensView}
				{locale}
			/>
		</section>
	{:else if sentence}
		<div class="mb-3">
			<EvidenceQuote quote={sentence.quote}>{sentence.cite}</EvidenceQuote>
		</div>
	{/if}
	{#if onOnlyYou && candidate.outcome === 'pending' && !candidate.endsTie && (candidate.kind === 'relation' || candidate.kind === 'value_claim')}
		<label class="mb-2 flex min-h-11 items-center gap-2 text-body text-ink-2">
			<input
				type="checkbox"
				class="size-5 flex-none accent-primary"
				checked={onlyYou}
				onchange={(event) => onOnlyYou(event.currentTarget.checked)}
			/>
			{t.diffCard.onlyYou}
		</label>
	{/if}
	{#if onSameAs && candidate.outcome === 'pending' && candidate.sameAs && candidate.sameAs.length > 0}
		<!-- LOR-2002: asked once, with what each of the two says (guardrail 3): what this card
		     says is above, what the other says is here. Accept keeps them two. -->
		<section class="mb-3 max-w-measure border-t border-line pt-3" data-same-as>
			<svelte:element this={`h${blockHeadingLevel}`} class="text-meta font-semibold text-ink-2">
				{t.diffCard.sameAs.question}
			</svelte:element>
			<ul class="mt-2 space-y-3">
				{#each candidate.sameAs as other (other.id)}
					<li>
						<p class="text-body font-semibold text-ink">{other.name}</p>
						{#if other.excerpt}
							<EvidenceQuote quote={other.excerpt}>
								{t.diffCard.sameAs.source(other.path)}
							</EvidenceQuote>
						{:else}
							<p class="text-meta text-muted">{t.diffCard.sameAs.source(other.path)}</p>
						{/if}
						<Button
							variant="secondary"
							class="mt-2 h-auto min-h-11 whitespace-normal sm:min-h-10"
							onclick={() => onSameAs(other.id)}
						>
							{t.diffCard.sameAs.same(other.name)}
						</Button>
					</li>
				{/each}
			</ul>
			<p class="mt-2 text-meta text-muted">{t.diffCard.sameAs.orNew}</p>
		</section>
	{/if}
	{#if candidate.mention && candidate.outcome === 'pending'}
		{#if onAccept && onReject}
			{@const mention = candidate.mention}
			<div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap" data-actions={!footless || null}>
				{#if mention.linked && !footless}
					<Button class="h-11 sm:h-10" hint={keys?.accept} onclick={onAccept}>
						{t.diffCard.mention.keep}
					</Button>
				{/if}
				{#if mention.sentences.length > 0}
					<Button variant="secondary" class="h-11 sm:h-10" onclick={onRemoveSentences}>
						{t.diffCard.mention.remove(mention.sentences.length)}
					</Button>
				{/if}
				{#if !footless}
					<Button variant="ghost" class="h-11 sm:h-10" hint={keys?.reject} onclick={onReject}>
						{t.diffCard.mention.leave}
					</Button>
				{/if}
			</div>
		{/if}
	{:else if footless}
		{#if candidate.outcome === 'pending' && candidate.notAdmitted && !candidate.notAdmitted.shipped && onWidenAndAccept}
			<!-- Issue #628: widening the type is its own consent, named on its own button. -->
			<Button
				variant="secondary"
				class="h-auto min-h-11 py-1 whitespace-normal"
				onclick={onWidenAndAccept}
			>
				{t.diffCard.notAdmittedWidenButton}
			</Button>
		{/if}
	{:else if candidate.outcome === 'pending' && (candidate.waitingOnEntries.length > 0 || candidate.currentText !== null) && onReject}
		<Button variant="secondary" class="h-11 sm:h-10" hint={keys?.reject} onclick={onReject}>
			{t.diffCard.reject}
		</Button>
	{:else if candidate.outcome === 'pending' && onAccept && onReject}
		<!-- Issue #148 (I10 = B): C6's keyboard queue (j/k/a/r/u) doesn't reach a
		     phone, so below `sm` these are the primary way to decide - full width,
		     44px minimum, side by side rather than the compact auto-width pair a
		     mouse gets at `sm` and up. -->
		<div class="flex gap-2" data-actions>
			<Button class="h-11 flex-1 sm:h-10 sm:flex-none" hint={keys?.accept} onclick={onAccept}>
				{t.diffCard.accept}
			</Button>
			{#if candidate.notAdmitted && !candidate.notAdmitted.shipped && onWidenAndAccept}
				<!-- Issue #628: the label names both effects it takes - widening the type is
				     content, and guardrail 1 says the GM has to consent to it explicitly, which
				     naming it here (rather than widening silently inside a plain "Accept" retry)
				     is what makes clicking this button that consent. -->
				<Button
					variant="secondary"
					class="h-auto min-h-11 flex-1 py-1 whitespace-normal sm:min-h-10 sm:flex-none"
					onclick={onWidenAndAccept}
				>
					{t.diffCard.notAdmittedWidenButton}
				</Button>
			{/if}
			<Button
				variant="secondary"
				class="h-11 flex-1 sm:h-10 sm:flex-none"
				hint={keys?.reject}
				onclick={onReject}
			>
				{t.diffCard.reject}
			</Button>
		</div>
	{:else if candidate.outcome === 'accepted' && onUndo}
		<button type="button" class="text-meta text-muted underline hover:text-ink-2" onclick={onUndo}>
			{t.diffCard.undo}
		</button>
	{/if}

	{#if showRejectChips && onRejectReason}
		<div class="mt-3 border-t border-line pt-3">
			<RejectChips onPick={onRejectReason} {locale} />
		</div>
	{/if}
</ProposalFrame>
