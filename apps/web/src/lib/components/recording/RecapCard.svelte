<!--
	LOR-2284: one change the evening proposes, in the queue's grammar: all it would write, the part
	only the GM keeps, the words it comes from, and Accept, Correct or No, each with its undo. A near
	name asks first whether it is somebody the world already has.
-->
<script lang="ts">
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import RejectChips from '#lib/components/proposals/RejectChips.svelte';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import { swallowEarlyClick } from '#lib/components/proposals/decision-keys.ts';
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { ShippedEntityKind } from '@canonry/db/schema';
	import type { PageData } from '../../../routes/w/[universe]/recap/[id]/$types';
	import { compose, plain } from './recap.ts';
	import { clock } from './recording.svelte.ts';
	import type { Evening } from './evening.svelte.ts';

	type Card = PageData['cards'][number];

	let {
		card,
		evening,
		universeSlug,
		locale,
		entry
	}: {
		card: Card;
		evening: Evening;
		universeSlug: string;
		locale: Locale;
		/** The entry a change is about. */
		entry?: { name: string; slug: string; kind: ShippedEntityKind } | undefined;
	} = $props();

	const t = $derived(messages(locale).recording.recap);
	const row = $derived(evening.row(card.id));
	const outcome = $derived(row?.outcome ?? card.outcome);
	const open = $derived(outcome === 'pending');
	const current = $derived(evening.decisions.currentId === card.id);
	const editing = $derived(evening.editing === card.id);

	let draftName = $state('');
	let draftText = $state('');

	$effect(() => {
		if (editing) {
			draftName = card.name;
			draftText = plain(card.open);
		}
	});

	const title = $derived(card.type === 'new' ? card.name : t.change(entry?.name ?? card.name));

	function save() {
		void evening.save(card.id, {
			...(card.type === 'new' ? { name: draftName } : {}),
			body: compose(card.head, draftText, card.gm),
			version: card.version
		});
	}
</script>

<ProposalFrame
	decided={!open}
	role="article"
	class={[
		'grid gap-3 p-4 transition-colors',
		!open && 'border-transparent bg-panel-2',
		outcome === 'rejected' && 'opacity-60'
	]}
	tabindex={-1}
	data-recap-card={card.id}
	data-current={current || undefined}
	onfocusin={() => evening.look(card.id)}
	onclickcapture={(event: MouseEvent) => swallowEarlyClick(event, evening.decisions.settled())}
>
	<header class="flex items-center gap-3">
		<KindSymbol kind={entry?.kind ?? card.kind} size="sm" />
		<div class="min-w-0">
			{#if card.type === 'new'}
				<p class="text-meta text-ink-2">{t.newEntry(card.kindLabel)}</p>
			{/if}
			<h3 class="font-serif text-title break-words text-ink">
				{#if entry && card.type === 'change'}
					<InlineLink href={resolve(`w/${universeSlug}/e/${entry.slug}`)}>{title}</InlineLink>
				{:else}
					{title}
				{/if}
			</h3>
		</div>
		{#if card.gmOnly}
			<span class="ml-auto rounded-full bg-panel-2 px-2 text-meta font-semibold text-ink-2">
				{t.onlyYou}
			</span>
		{/if}
	</header>

	{#if editing}
		<form
			class="grid gap-2"
			onsubmit={(event) => {
				event.preventDefault();
				save();
			}}
		>
			{#if card.type === 'new'}
				<Input bind:value={draftName} aria-label={t.who} maxlength={200} />
			{/if}
			<Textarea bind:value={draftText} aria-label={t.correct} rows={4} />
			<div class="flex flex-wrap gap-2">
				<Button type="submit" busy={evening.decisions.busy}>{t.save}</Button>
				<Button type="button" variant="ghost" onclick={() => (evening.editing = null)}>
					{t.cancel}
				</Button>
			</div>
		</form>
	{:else}
		{#if card.open}
			<p class="font-serif text-body whitespace-pre-line text-ink" data-adds>
				{plain(card.open)}
			</p>
		{/if}
		{#if card.gm.length}
			<div class="rounded-md bg-panel-2 px-3 py-2">
				<p class="text-meta font-semibold text-ink-2">{t.onlyYou}</p>
				{#each card.gm as line, at (at)}
					<p class="font-serif text-body text-ink">{plain(line)}</p>
				{/each}
			</div>
		{/if}
	{/if}

	{#each card.quotes.slice(0, 2) as quote, at (at)}
		<EvidenceQuote quote={quote.text}>{clock(quote.atMs)} · {quote.who}</EvidenceQuote>
	{/each}

	{#if open && card.near.length}
		{#each card.near as near (near.id)}
			<div class="grid gap-2 rounded-md bg-selected px-3 py-2">
				<p class="font-semibold text-ink">{t.same(near.name)}</p>
				{#if near.excerpt}<p class="text-meta text-ink-2">{near.excerpt}</p>{/if}
				<Button
					class="justify-self-start"
					disabled={evening.decisions.busy}
					onclick={() => void evening.decide(card.id, 'sameAs', { sameAsId: near.id })}
				>
					{t.isHim}
				</Button>
			</div>
		{/each}
	{/if}

	<div class="flex flex-wrap items-center gap-2">
		{#if open && !editing}
			<Button
				variant={card.near.length ? 'secondary' : 'default'}
				disabled={evening.decisions.busy}
				hint={current ? 'A' : undefined}
				onclick={() => void evening.decide(card.id, 'accept')}
			>
				{card.near.length ? t.another : t.accept}
			</Button>
			<Button
				variant="secondary"
				disabled={evening.decisions.busy}
				hint={current ? 'E' : undefined}
				onclick={() => (evening.editing = card.id)}
			>
				{t.correct}
			</Button>
			<Button
				variant="ghost"
				disabled={evening.decisions.busy}
				hint={current ? 'S' : undefined}
				onclick={() => void evening.decide(card.id, 'reject')}
			>
				{card.near.length ? t.nobody : t.reject}
			</Button>
		{:else if !open}
			<p class="flex-1 font-semibold text-ink-2" data-decided>
				{outcome === 'rejected' ? t.rejected : t.accepted}
			</p>
			{#if outcome === 'accepted' || outcome === 'rejected'}
				<Button
					variant="ghost"
					disabled={evening.decisions.busy}
					onclick={() => void evening.decide(card.id, 'undo')}
				>
					{t.undo}
				</Button>
			{/if}
		{/if}
	</div>
	{#if evening.decisions.rejectChipsFor === card.id}
		<RejectChips onPick={(reason) => void evening.decisions.pickReason(reason)} {locale} />
	{/if}
	{#if current && evening.decisions.failure}
		<p class="text-meta text-danger" role="alert">{evening.decisions.failure}</p>
	{/if}
</ProposalFrame>
