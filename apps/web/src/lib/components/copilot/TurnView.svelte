<script lang="ts">
	/**
	 * One question and what came back: the answer, what it was written from, what it proposes,
	 * and what went wrong when something did. The pane beside a page and the Ask page at full
	 * width draw the same one.
	 */
	import { page } from '$app/state';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
	import SearchIcon from '@lucide/svelte/icons/search';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { askSignals, presenceOf } from '#lib/components/loremaster/face.ts';
	import { paletteState } from '#lib/components/palette/palette-state.svelte.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { liveSource, type Turn, type TurnCards } from '#lib/ask/turns.ts';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';
	import TurnProposals from './TurnProposals.svelte';
	import TurnSources from './TurnSources.svelte';

	let {
		turn,
		cards,
		universeSlug,
		locale,
		compact,
		aiEnabled,
		periodEnd,
		latest,
		busy,
		onRetry,
		onAskRest,
		onOpenEntry
	}: {
		turn: Turn;
		/** Which of the turn's proposals this turn draws, and which a turn above already does. */
		cards: TurnCards;
		universeSlug: string;
		locale: Locale;
		/** The pane beside a page, where a question heads its turn more quietly. */
		compact: boolean;
		aiEnabled: boolean;
		periodEnd: Date | null;
		/** The conversation's last turn, the only one that can be gone on from. */
		latest: boolean;
		/** A turn is in flight, so nothing else can be asked. */
		busy: boolean;
		onRetry: (turnId: string) => void;
		onAskRest: () => void;
		onOpenEntry?: (slug: string) => void;
	} = $props();
	// What asking costs here, said wherever a press asks again.
	const askCredits = $derived((page.data as { askCredits?: number }).askCredits);

	// A turn drawn while it was still asking fails in front of the reader; one from the
	// history failed long ago.
	const live = untrack(() => turn.asking);
	const t = $derived(messages(locale).universe.ask);
	const face = $derived(messages(locale).loremaster);
	/** At full width the Loremaster stands beside the question he is answering (RD5): the
	 * latest one, asked here. A failure draws him in its own block. */
	const big = $derived(!compact && latest && !turn.record && !turn.failure);
	const presence = $derived(presenceOf(askSignals(turn), face));
	const sources = $derived(turn.record ?? turn.sources.map(liveSource));
	const resumes = $derived(
		periodEnd ? dateFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(periodEnd) : null
	);
</script>

<article id="turn-{turn.id}" class="grid scroll-mt-(--page-band-h) gap-3">
	<div class="flex items-end gap-4">
		<h2
			class={compact
				? 'text-title font-semibold text-ink'
				: 'min-w-0 flex-1 font-display text-head break-words text-ink'}
		>
			{turn.question}
		</h2>
		{#if big}
			<LoremasterFace
				{...presence}
				size={128}
				layout="stack"
				figureClass="aspect-[940/910] max-sm:h-auto! max-sm:w-20! [&>svg]:size-full"
				class="flex-none gap-0! [&>span:last-child]:sr-only"
			/>
		{/if}
	</div>

	{#if turn.asking && turn.answer.length === 0}
		{#if big}
			<p class="text-body text-ink-2" aria-hidden="true">{presence.sentence}</p>
		{:else}
			<LoremasterFace {...presence} size={48} />
		{/if}
	{/if}

	{#if turn.generated === false && aiEnabled}
		<Notice tone="info">{t.noLiveModel}</Notice>
	{/if}

	{#if turn.answer.length > 0}
		<!-- Not marked as proposed: an answer is not canon and nothing about it is accepted
		     (#414). `aria-busy` rather than `aria-live`, which would read every word. -->
		<p class="font-serif text-prose whitespace-pre-wrap text-ink" aria-busy={turn.asking}>
			{turn.answer}{#if turn.asking}<span
					aria-hidden="true"
					class="ml-0.5 inline-block h-4 w-0.5 bg-lore align-middle motion-safe:animate-pulse"
				></span>{/if}
		</p>
	{/if}

	{#if turn.failure?.reason === 'credits'}
		<div class="grid gap-3 rounded-lg bg-panel-2 p-4">
			<LoremasterFace face="sorry" sentence={turn.failure.message} size={48} fresh={live} />
			<p class="text-body text-ink-2">{t.noCredits.body(resumes)}</p>
			<div class="flex flex-wrap gap-2">
				<Button href={resolve('settings/billing')} size="sm">{t.noCredits.plans}</Button>
				<Button
					type="button"
					variant="secondary"
					size="sm"
					onclick={() => (paletteState.open = true)}
				>
					<SearchIcon aria-hidden="true" />{t.noCredits.search}
				</Button>
			</div>
		</div>
	{:else if turn.failure}
		<div class="grid gap-3 rounded-lg bg-panel-2 p-4">
			<LoremasterFace face="sorry" sentence={turn.failure.message} size={48} fresh={live} />
			<p class="text-body text-ink-2">
				{turn.proposals.length > 0
					? t.failedWithDraftBody
					: turn.answer.length > 0
						? t.interruptedBody
						: t.failedBody}
			</p>
			<!-- Not where it already proposed something: asking again would drop the cards and
			     draft, and charge, a second time. -->
			{#if turn.proposals.length === 0}
				<div>
					<Button type="button" size="sm" disabled={busy} onclick={() => onRetry(turn.id)}>
						<RotateCcwIcon aria-hidden="true" />{t.retry}
						{#if aiEnabled && askCredits !== undefined}
							<Cost credits={askCredits} what={messages(locale).credits.paid.answer} />
						{/if}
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
					onclick={onAskRest}
				>
					{t.askRest}
					{#if aiEnabled && askCredits !== undefined}
						<Cost credits={askCredits} what={messages(locale).credits.paid.answer} />
					{/if}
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

	{#if !turn.failure || sources.length > 0}
		<TurnSources {sources} seen={turn.sourcesSeen} {universeSlug} {locale} {onOpenEntry} />
	{/if}

	{#if turn.keepError}
		<p class="text-meta text-danger">{turn.keepError}</p>
	{/if}
</article>
