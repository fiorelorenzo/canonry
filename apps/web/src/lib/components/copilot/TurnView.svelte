<script lang="ts">
	/**
	 * One question and what came back, the answer first (LOR-2256): the question in a quiet
	 * bubble, the answer under it, what it proposes, then its sources, which wait until it is
	 * finished, and what can be done with it. The bar and the Ask page draw the same one.
	 */
	import OutOfCredits from '#lib/components/credits/OutOfCredits.svelte';
	import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { askSignals, presenceOf } from '#lib/components/loremaster/face.ts';
	import { openField } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { stepLevel, type AskDetailLevel } from '#lib/ask/levels.ts';
	import { liveSource, type Turn, type TurnCards } from '#lib/ask/turns.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { answerAsText } from '#lib/ask/answer-blocks.ts';
	import AnswerText from './AnswerText.svelte';
	import TurnProposals from './TurnProposals.svelte';
	import TurnSources from './TurnSources.svelte';
	import type { WorldNames } from './entry-links.svelte.ts';

	let {
		turn,
		cards,
		names,
		universeSlug,
		locale,
		aiEnabled,
		askCredits,
		latest,
		busy,
		rewrite,
		onAsk,
		onRetry
	}: {
		turn: Turn;
		/** Which of the turn's proposals this turn draws, and which a turn above already does. */
		cards: TurnCards;
		names: WorldNames;
		universeSlug: string;
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		/** The conversation's last turn, the only one that can be gone on from. */
		latest: boolean;
		/** A turn is in flight, so nothing else can be asked. */
		busy: boolean;
		/** The question above asked again at another length: labelled so, and not repeated. */
		rewrite: 'deeper' | 'shorter' | null;
		onAsk: (question: string, level?: AskDetailLevel) => void;
		onRetry: (turnId: string) => void;
	} = $props();

	const t = $derived(messages(locale).universe.ask);
	const presence = $derived(presenceOf(askSignals(turn), messages(locale).loremaster));
	const sources = $derived(turn.record ?? turn.sources.map(liveSource));
	const waiting = $derived(turn.asking && turn.answer.length === 0);

	/** Past eight seconds without a word, the wait is said to be long. */
	let slow = $state(false);
	$effect(() => {
		if (!waiting) return;
		const timer = setTimeout(() => (slow = true), 8000);
		return () => {
			clearTimeout(timer);
			slow = false;
		};
	});

	let copied = $state(false);
	async function copy() {
		await navigator.clipboard.writeText(answerAsText(turn.answer));
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}

	// Not where it proposed something: asking again would draft, and charge, a second time. A
	// kept turn does not say whether it did. Nor under a list read from the app, which has one
	// length.
	const again = $derived(
		aiEnabled &&
			turn.record === null &&
			turn.generated !== false &&
			turn.proposals.length === 0 &&
			!turn.answer.includes('](/w/')
			? ([
					[t.shorter, stepLevel(turn.detailLevel, -1)],
					[t.deeper, stepLevel(turn.detailLevel, 1)]
				] as const)
			: []
	);
	const action =
		'inline-flex items-center gap-1.5 min-h-10 rounded-[0.8125rem] px-3 text-meta font-semibold text-ink-2 hover:bg-panel-2 hover:text-ink disabled:opacity-50 pointer-coarse:min-h-11';
</script>

{#snippet price()}
	{#if askCredits > 0}
		<span class="inline-flex opacity-70">
			<Cost credits={askCredits} what={messages(locale).credits.paid.answer} />
		</span>
	{/if}
{/snippet}

<article id="turn-{turn.id}" class="grid scroll-mt-(--page-band-h) grid-cols-[minmax(0,1fr)] gap-3">
	{#if rewrite}
		<h2 class="text-meta font-semibold text-ink-2" data-rewrite={rewrite}>{t[rewrite]}</h2>
	{:else}
		<h2
			class="ml-auto w-fit max-w-[82%] rounded-[1.25rem] rounded-br-md bg-panel-2 px-4 py-2 text-title font-semibold break-words whitespace-pre-wrap text-ink"
		>
			{turn.question}
		</h2>
	{/if}

	{#if waiting}
		<p class="flex items-center gap-2.5 text-body text-ink-2" data-thinking>
			<span class="flex gap-1" aria-hidden="true">
				{#each [0, 1, 2] as dot (dot)}
					<span
						class="size-1.5 rounded-full bg-lore motion-safe:animate-pulse"
						style:animation-delay="{dot * 200}ms"
					></span>
				{/each}
			</span>
			{presence.sentence}
			{#if slow}{t.slow}{/if}
		</p>
	{/if}

	{#if turn.generated === false && aiEnabled}
		<Notice tone="info">{t.noLiveModel}</Notice>
	{/if}

	{#if turn.answer.length > 0}
		<AnswerText answer={turn.answer} asking={turn.asking} {names} {universeSlug} {locale} />
	{/if}

	{#if turn.failure?.reason === 'credits'}
		<div data-failure="credits">
			<OutOfCredits title={turn.failure.message} cost={askCredits}>
				{#snippet actions()}
					<Button type="button" variant="secondary" size="sm" onclick={openField}>
						<SearchIcon aria-hidden="true" />{t.noCredits.search}
					</Button>
				{/snippet}
			</OutOfCredits>
		</div>
	{:else if turn.failure}
		<div class="grid gap-2 rounded-lg bg-panel-2 p-4" data-failure="failed">
			<p class="text-title font-semibold text-ink">{turn.failure.message}</p>
			<p class="text-body text-ink-2">
				{turn.proposals.length > 0
					? t.failedWithDraftBody
					: turn.answer.length > 0
						? t.interruptedBody
						: t.failedBody}
			</p>
			{#if turn.proposals.length === 0}
				<div>
					<Button type="button" size="sm" disabled={busy} onclick={() => onRetry(turn.id)}>
						<RotateCcwIcon aria-hidden="true" />{t.retry}
						{@render price()}
					</Button>
				</div>
			{/if}
		</div>
	{/if}

	{#if turn.loss}
		<!-- #678: directly under the sentence it stops short. The second line only when a
		     proposal really was lost (guardrail 7). -->
		<Notice tone="warn">
			{#if turn.loss.truncated}
				<p>{t.truncated.notice}</p>
			{/if}
			{#if turn.loss.lostProposals > 0}
				<p>{t.truncated.proposalsLost(turn.loss.lostProposals)}</p>
			{/if}
			{#if turn.loss.truncated && latest}
				<Button
					type="button"
					variant="secondary"
					size="sm"
					class="mt-2"
					disabled={busy}
					onclick={() => onAsk(t.restQuestion)}
				>
					{t.askRest}
					{@render price()}
				</Button>
			{/if}
		</Notice>
	{/if}

	{#if turn.proposals.length > 0 || turn.proposalFailures.length > 0}
		<TurnProposals
			proposals={cards.fresh}
			again={cards.again}
			failures={turn.proposalFailures}
			{universeSlug}
			{locale}
		/>
	{/if}

	{#if !turn.asking && (!turn.failure || sources.length > 0)}
		<TurnSources
			{sources}
			seen={turn.sourcesSeen}
			answer={turn.answer}
			{names}
			{universeSlug}
			{locale}
		/>
	{/if}

	{#if !turn.asking && !turn.failure && turn.answer.length > 0}
		<div class="-ml-3 flex flex-wrap gap-1" data-answer-actions>
			{#each again as [label, level] (label)}
				{#if level}
					<button
						type="button"
						class={action}
						disabled={busy}
						onclick={() => onAsk(turn.question, level)}
					>
						{label}
						{@render price()}
					</button>
				{/if}
			{/each}
			<button type="button" class={action} onclick={copy}>{copied ? t.copied : t.copy}</button>
		</div>
	{/if}

	{#if turn.keepError}
		<p class="text-meta text-danger">{turn.keepError}</p>
	{/if}
</article>
