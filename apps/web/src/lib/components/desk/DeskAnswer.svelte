<!--
	The Loremaster asked from the desk's field: the answer in the reading face with the sentences it
	was written from, each one a press from where it is written (guardrail 3). The field never draws
	this on a covered screen.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { stripMentionSyntax } from '@canonry/lang';
	import CloseIcon from '@lucide/svelte/icons/x';
	import OutOfCredits from '#lib/components/credits/OutOfCredits.svelte';
	import { refreshCredits } from '#lib/components/credits/refresh.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { streamAsk } from '#lib/ask/stream.ts';
	import { liveSource, type SourceRef } from '#lib/ask/turns.ts';
	import type { WorldIndex } from '#lib/desk/world.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		slug,
		question,
		index,
		locale,
		price,
		onopen,
		onrules,
		onclose
	}: {
		slug: string;
		question: string;
		index: WorldIndex;
		locale: Locale;
		price: number;
		onopen: (entryId: string) => void;
		onrules: (pageId: string) => void;
		onclose: () => void;
	} = $props();

	const m = $derived(messages(locale));
	const t = $derived(m.desk.field);

	let answer = $state('');
	let sources = $state.raw<SourceRef[]>([]);
	let asking = $state(true);
	let failure = $state<{ reason: 'credits' | 'failed'; message: string } | null>(null);

	onMount(() => {
		void streamAsk(
			{
				universeSlug: slug,
				question,
				detailLevel: 'short',
				askedFromPath: `/w/${slug}/table`
			},
			{
				onSources: (found) => (sources = found.map(liveSource)),
				onToken: (delta) => (answer += delta),
				onError: (message, reason) => (failure = { reason, message })
			}
		)
			.catch(() => (failure = { reason: 'failed', message: m.universe.ask.askFailed }))
			.finally(() => {
				asking = false;
				if (price > 0) void refreshCredits();
			});
	});

	const entryOf = (source: SourceRef) => (source.slug ? index.bySlug.get(source.slug) : undefined);

	// What the answer names stands first, so its sentence is not below the fold.
	const named = (source: SourceRef) =>
		Number(!!source.name && answer.toLocaleLowerCase().includes(source.name.toLocaleLowerCase()));
	const shown = $derived(sources.toSorted((a, b) => named(b) - named(a)).slice(0, 4));
</script>

<div class="flex max-h-[min(32rem,62dvh)] flex-col gap-3 overflow-y-auto p-4 md:p-5" data-ask>
	<div class="flex items-start gap-2">
		<h2 class="min-w-0 flex-1 text-body font-semibold break-words text-muted">{question}</h2>
		<Button
			type="button"
			variant="ghost"
			size="icon"
			aria-label={m.desk.peek.close}
			onclick={onclose}
		>
			<CloseIcon aria-hidden="true" class="size-5" />
		</Button>
	</div>
	<div aria-live="polite" aria-busy={asking}>
		{#if answer}
			<p class="max-w-measure font-serif text-prose whitespace-pre-wrap text-ink">
				{stripMentionSyntax(answer)}
			</p>
		{:else if asking}
			<p class="text-body text-muted">{t.searching}</p>
		{/if}
	</div>
	{#if failure?.reason === 'credits'}
		<OutOfCredits title={failure.message} cost={price} />
	{:else if failure}
		<Notice tone="danger" role="alert">{failure.message}</Notice>
	{/if}
	{#if !asking && sources.length}
		<ul class="flex flex-col gap-1">
			{#each shown as source (source.key)}
				{@const entry = entryOf(source)}
				<li class="rounded-lg bg-panel px-3 py-2">
					<p class="font-serif text-body break-words text-ink-2">{source.statement}</p>
					{#if entry}
						<Button
							type="button"
							variant="link"
							class="min-h-11 px-0"
							onclick={() => onopen(entry.id)}
						>
							{source.name}
						</Button>
					{:else if source.rulesPage?.id}
						<Button
							type="button"
							variant="link"
							class="min-h-11 px-0"
							onclick={() => onrules(source.rulesPage!.id!)}
						>
							{source.name}
						</Button>
					{:else if source.url}
						<a
							class="inline-flex min-h-11 items-center text-meta font-semibold underline underline-offset-4"
							href={source.url}
							target="_blank"
							rel="external noreferrer"
						>
							{source.name}
						</a>
					{:else}
						<p class="text-meta text-muted">{source.name}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</div>
