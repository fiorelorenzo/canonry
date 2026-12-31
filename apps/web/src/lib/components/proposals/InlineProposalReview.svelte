<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	/**
	 * Issue #345: C6's review queue, rendered where the proposal was born instead of on a
	 * screen you navigate to. Since LOR-1594 (RD8) it is the entry pane's decision view: what
	 * the entry's saves touch and what is proposed for the entry itself, one card at a time. Same card (`ProposalDiffCard`), same C4 diff, same C5 evidence
	 * popover, same C7 reject chips, same `j k a r u` and the same always-visible buttons, so
	 * this is one review surface appearing in more than one place, not a second one competing
	 * with the inbox (C2). The inbox and the plan queue are untouched and stay the answer when
	 * there are twelve of these; what changes is that dealing with one no longer costs a
	 * navigation and the loss of everything you were reading.
	 *
	 * Guardrail 1, three ways, none of them optional:
	 *  - one card at a time, and the only two decisions on it are for that one proposal. There
	 *    is no control here that touches a proposal the GM is not reading, so there is nothing
	 *    to grow an "accept all" out of.
	 *  - accepting reaches exactly the entry named on the card being read.
	 *  - every write goes through `Decisions`, one proposal id per request.
	 *
	 * The keyboard is bound to this region rather than to the window, unlike `DecisionQueue`,
	 * and that difference is deliberate: that page is nothing but a queue, while an entry
	 * is a reading surface with its own controls, and a bare `a` that accepts canon while
	 * somebody is reading prose is not a shortcut, it is a trap. The region takes focus when
	 * it appears (`focusRegion`, called by the entry page when a draft lands), so keyboard
	 * users reach the same keystrokes without a single Tab. The keys, the writes and the card are
	 * the queue's own (`Decisions`, `DecisionCard`).
	 */
	import { tick, untrack } from 'svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { KeyHint, type KeyHintPair } from '#lib/components/ui/key-hint/index.ts';
	import type { ReviewSentence } from '#lib/server/entry-review.ts';
	import DecisionCard from './DecisionCard.svelte';
	import { Decisions } from './decisions.svelte.ts';
	import type { DiffCandidateView } from './ProposalDiffCard.svelte';

	let {
		candidates,
		sentences = {},
		universeSlug,
		locale,
		headingLevel,
		onDecided
	}: {
		/** Already enriched server-side, exactly as the queue receives them, in the order to
		 * decide them. */
		candidates: DiffCandidateView[];
		/** The sentence behind each card, by proposal id (guardrail 3). */
		sentences?: Record<string, ReviewSentence>;
		universeSlug: string;
		locale: Locale;
		/** Issue #526: forwarded straight to the card - this region has no heading of its own
		 * (it is `aria-label`led, not titled), so the caller states the level. */
		headingLevel: 2 | 3;
		/** Fired after a decision the surrounding page has to reflect: on the entry page an
		 * accepted `update` changes the prose above this region, so the page re-runs its own
		 * load rather than this component patching canon text it does not own. */
		onDecided?: (action: 'accept' | 'reject' | 'undo', candidate: DiffCandidateView) => void;
	} = $props();

	let t = $derived(messages(locale).proposals);

	// C6's vocabulary is one vocabulary, stated once. `KeyHint` hides itself below `sm`.
	let keyPairs = $derived<KeyHintPair[]>([
		{ key: 'j', label: t.queue.keyboardNext },
		{ key: 'k', label: t.queue.keyboardPrevious },
		{ key: 'a', label: t.queue.keyboardAccept },
		{ key: 's', label: t.queue.keyboardReject },
		{ key: 'u', label: t.queue.keyboardUndo }
	]);

	type Row = DiffCandidateView & { title: string | null; card: 'change' | 'mention' };
	const rowOf = (candidate: DiffCandidateView): Row => ({
		...candidate,
		title: candidate.targetName,
		card: candidate.mention ? 'mention' : 'change'
	});

	let region = $state<HTMLElement | null>(null);

	/** The card in view stays on screen, under the page's sticky header: cards differ in height,
	 * and the next one's buttons must not be left above it. */
	async function reveal(): Promise<void> {
		await tick();
		region?.scrollIntoView({ block: 'nearest' });
	}

	export function focusRegion(): void {
		region?.focus({ preventScroll: true });
		void reveal();
	}

	// The initial value on purpose; the `$effect` below is what folds in later loads, because a
	// card decided in this session has to keep its outcome across the page's own reload.
	// svelte-ignore state_referenced_locally
	const decisions = new Decisions<Row>(candidates.map(rowOf), {
		universeSlug: () => universeSlug,
		locale: () => locale,
		focus: focusRegion,
		seen: (row) => row.version,
		changed: () => void invalidateAll(),
		movedOn: (id, currentText) => {
			decisions.rows = decisions.rows.map((row) => (row.id === id ? { ...row, currentText } : row));
		},
		notAdmitted: (id, notAdmitted) => {
			decisions.rows = decisions.rows.map((row) => (row.id === id ? { ...row, notAdmitted } : row));
		},
		opened: (id, diff) => {
			decisions.rows = decisions.rows.map((row) =>
				row.id === id ? { ...row, diff, openable: false } : row
			);
		},
		plotSettled: (id, diff) => {
			decisions.rows = decisions.rows.map((row) =>
				row.id === id ? { ...row, diff, plot: [] } : row
			);
		},
		decided: (action, row) => {
			if (action === 'accept' || action === 'widenAndAccept' || action === 'removeSentences') {
				onDecided?.('accept', row);
			} else if (action === 'reject' || action === 'undo') onDecided?.(action, row);
		}
	});

	$effect(() => {
		const rows = candidates.map(rowOf);
		untrack(() => decisions.follow(rows));
	});

	let current = $derived(decisions.current);
</script>

<!-- Furniture, so neutral: round eleven's P2 takes the copilot's hue off everything that is
     not a word a model wrote. The marking inside the card and the diff's own tint are
     `ProposalDiffCard`'s, and stay its business. -->
<!-- The keydown listener belongs on the region and not on the window, which is the whole
     point: see this component's own header. It is focusable, it is labelled, and it
     announces its key vocabulary, so the keystrokes are reachable and discoverable rather
     than ambient. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
	bind:this={region}
	tabindex="-1"
	onkeydown={decisions.onKeydown}
	aria-label={t.inline.regionLabel}
	aria-busy={decisions.busy}
	class="scroll-mt-(--page-band-h) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
>
	<div class="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-meta text-muted">
		<span>
			{decisions.pending > 0 ? t.inline.heading(decisions.pending) : t.inline.headingSettled}
			{#if decisions.rows.length > 1}
				<span class="ml-1 font-mono">
					{t.inline.position(decisions.position + 1, decisions.rows.length)}
				</span>
			{/if}
		</span>
		<KeyHint pairs={keyPairs} />
	</div>

	{#if decisions.rows.length > 1}
		<div class="mb-2 flex flex-wrap gap-1">
			{#each decisions.rows as item, index (item.id)}
				<button
					type="button"
					class="flex min-h-9 min-w-9 items-center justify-center rounded-md border px-2.5 py-1.5 font-mono text-meta"
					class:border-transparent={item.id === decisions.currentId}
					class:bg-selected={item.id === decisions.currentId}
					class:border-line={item.id !== decisions.currentId}
					class:text-ok={item.outcome === 'accepted'}
					class:text-danger={item.outcome === 'rejected'}
					aria-current={item.id === decisions.currentId ? 'true' : undefined}
					onclick={() => decisions.select(item.id)}
				>
					{index + 1}
				</button>
			{/each}
		</div>
	{/if}

	<DecisionCard
		{decisions}
		card={current
			? { type: 'change', candidate: current, sentence: sentences[current.id] ?? null }
			: null}
		{universeSlug}
		{locale}
		{headingLevel}
	/>
</section>
