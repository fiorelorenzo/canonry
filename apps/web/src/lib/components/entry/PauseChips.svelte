<script lang="ts">
	/**
	 * LOR-1317: what the margin says about the paragraph the GM paused on. The new names in it,
	 * each a click from being an entry (LOR-1257), and who it names that the rules hold to be
	 * over, come with no model; what a cheap model would read in it is added where the operator
	 * turned that on. Typing again cancels the request, and anything that fails is left out.
	 * Nothing here writes canon without its own click.
	 */
	import { tick, untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { refreshAll } from '$app/navigation';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { kindFromWriting } from '#lib/components/entries/kind-signal.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { decideProposal, InlineReviewError } from '#lib/proposals/inline.ts';
	import { noteAccept, refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
	import { swallowHeldDecision } from '#lib/components/proposals/decision-keys.js';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import type { EndedLine, Paused, PauseLine } from '#lib/pause.ts';
	import type { EntityKindKey } from '@canonry/db/schema';
	import { stripMentionSyntax } from '#lib/markdown.ts';

	let {
		paused,
		universeSlug,
		entitySlug,
		entryName,
		saved,
		entries,
		asked,
		locale,
		onLink,
		onUnlink,
		onFocusText
	}: {
		/** What the GM paused on, or `null` while typing. */
		paused: Paused | null;
		universeSlug: string;
		entitySlug: string;
		entryName: string;
		/** The saved text: an unchanged paragraph of it is not asked about again. */
		saved: string;
		entries: { name: string; slug: string }[];
		/** The names a save's reading already asks about, which have their own chips. */
		asked: string[];
		locale: Locale;
		/** Links the name of a new entry where it stands in the text; false when it found no
		 * place to. */
		onLink: (name: string, sentence: string) => boolean;
		/** Takes that link back, once the entry is undone. */
		onUnlink: (name: string) => void;
		/** Puts focus back in the text, when no chip is left to hold it. */
		onFocusText: () => void;
	} = $props();

	const t = $derived(messages(locale));
	const kinds = getKindCatalogue();
	const base = $derived(resolve(`w/${universeSlug}/e/${entitySlug}`));

	interface NameChip {
		name: string;
		sentence: string;
		kind: EntityKindKey;
		/** Whether the model read it, rather than the editor finding a capitalised name. */
		read: boolean;
	}

	let names = $state<NameChip[]>([]);
	let ended = $state<EndedLine[]>([]);
	let claims = $state<Extract<PauseLine, { type: 'reading' }>['claims']>([]);
	/** Chips the GM's click made into entries, kept with their undo. */
	let made = $state<(NameChip & { proposalId: string })[]>([]);
	let busy = $state<string | null>(null);
	let failure = $state<string | null>(null);
	/** Names answered here, which a later pause does not offer again. */
	const answered = new SvelteSet<string>();
	/** The kinds the GM picked, which a later pause does not guess over. */
	const picked = new SvelteMap<string, EntityKindKey>();
	/** What a screen reader is told when the chips change: who they are about, not all they say. */
	let announcement = $state('');
	let root = $state<HTMLDivElement>();

	const kindOf = (name: string, guess: () => EntityKindKey): EntityKindKey =>
		picked.get(name.toLowerCase()) ?? guess();

	function announce(): void {
		const about = [...names, ...ended].map((chip) => chip.name);
		announcement = about.length
			? t.entry.pause.announce(about.join(', '))
			: claims.length
				? t.entry.pause.wouldRead
				: '';
	}

	/** Puts focus on the button `selector` finds once the chips are drawn, else in the text. */
	async function focusChip(selector: string): Promise<void> {
		await tick();
		const button = root?.querySelector<HTMLElement>(selector);
		if (button) button.focus({ preventScroll: true });
		else onFocusText();
	}

	const known = (name: string) =>
		answered.has(name.toLowerCase()) ||
		asked.some((other) => other.toLowerCase() === name.toLowerCase()) ||
		entries.some((entry) => entry.name.toLowerCase() === name.toLowerCase());

	const guessKind = (name: string, sentence: string): EntityKindKey =>
		kindFromWriting(name, sentence, kinds())?.kind ?? 'character';

	$effect(() => {
		const current = paused;
		// Typing again cancels what is in flight, through the cleanup below, and leaves the chips.
		if (!current) return;
		const abort = new AbortController();
		untrack(() => void ask(current, abort.signal));
		return () => abort.abort();
	});

	function clear(): void {
		names = [];
		ended = [];
		claims = [];
		announcement = '';
	}

	async function ask(current: Paused, signal: AbortSignal): Promise<void> {
		if (saved.includes(current.text)) return clear();
		try {
			const response = await fetch(`${base}/pause`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					paragraph: current.open,
					entries: current.entries,
					names: current.names.map((found) => found.name)
				}),
				signal
			});
			if (!response.ok || !response.body) return clear();
			const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
			let buffer = '';
			for (;;) {
				const { done, value } = await reader.read();
				if (done) return;
				buffer += value;
				const lines = buffer.split('\n');
				buffer = lines.pop()!;
				for (const line of lines) if (line) take(current, JSON.parse(line) as PauseLine);
			}
		} catch {
			// Cancelled, or the answer broke: the margin says nothing rather than half of it.
			if (!signal.aborted) clear();
		}
	}

	function take(current: Paused, line: PauseLine): void {
		if (line.type === 'rules') {
			const rejected = new Set(line.rejected.map((name) => name.toLowerCase()));
			names = current.names
				.filter((found) => !rejected.has(found.name.toLowerCase()) && !known(found.name))
				.map((found) => ({
					...found,
					kind: kindOf(found.name, () => guessKind(found.name, found.sentence)),
					read: false
				}));
			ended = line.ended;
			claims = [];
			announce();
			return;
		}
		claims = line.claims;
		for (const read of line.names) {
			if (known(read.name)) continue;
			const chip = {
				name: read.name,
				sentence: read.quote,
				kind: kindOf(read.name, () => read.kind as EntityKindKey),
				read: true
			};
			const at = names.findIndex((other) => other.name.toLowerCase() === read.name.toLowerCase());
			if (at < 0) names = [...names, chip];
			else names[at] = chip;
		}
		announce();
	}

	/** The GM's one click on a name: the draft filed and accepted, or filed and turned down. */
	async function answer(chip: NameChip, action: 'accept' | 'reject'): Promise<void> {
		if (busy) return;
		busy = chip.name;
		failure = null;
		let focus: string | null = null;
		try {
			const response = await fetch(`${base}/pause/entry`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: chip.name, kind: chip.kind, sentence: chip.sentence })
			});
			if (!response.ok) throw new Error(t.entry.pause.failed);
			const { proposalId } = (await response.json()) as { proposalId: string };
			await decideProposal(universeSlug, proposalId, action);
			answered.add(chip.name.toLowerCase());
			names = names.filter((other) => other.name !== chip.name);
			if (action === 'accept') {
				made = [...made, { ...chip, proposalId }];
				noteAccept(universeSlug);
				await refreshAll();
				// A link made leaves the caret in the text, where the GM was writing.
				if (!onLink(chip.name, chip.sentence)) focus = '[data-pause-undo]';
			} else {
				focus = '[data-pause-create]';
				void refreshLoremaster(universeSlug);
			}
		} catch (err) {
			failure = err instanceof InlineReviewError ? err.message : t.entry.pause.failed;
		} finally {
			busy = null;
		}
		if (focus) await focusChip(focus);
	}

	async function undo(chip: NameChip & { proposalId: string }): Promise<void> {
		if (busy) return;
		busy = chip.name;
		failure = null;
		try {
			await decideProposal(universeSlug, chip.proposalId, 'undo');
			onUnlink(chip.name);
			answered.delete(chip.name.toLowerCase());
			made = made.filter((other) => other.proposalId !== chip.proposalId);
			names = [...names, chip];
			busy = null;
			// Before the page's data is asked for again, so focus never moves under a GM who has
			// gone back to writing meanwhile.
			await focusChip(`[data-pause-name="${CSS.escape(chip.name)}"] [data-pause-create]`);
			void refreshLoremaster(universeSlug);
			await refreshAll();
		} catch (err) {
			failure = err instanceof InlineReviewError ? err.message : t.entry.pause.failed;
		} finally {
			busy = null;
		}
	}
</script>

<!-- A held Enter decides one name, not the next one too (guardrail 1). -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={root} onkeydown={swallowHeldDecision} data-pause-chips>
	<p class="sr-only" role="status">{announcement}</p>
	{#if names.length || ended.length || claims.length || made.length || failure}
		<div class="space-y-3">
			<h2 class="text-meta font-semibold text-ink-2">{t.entry.pause.heading}</h2>
			{#each ended as line (line.name)}
				<div class="space-y-1.5 rounded-lg border border-line bg-panel p-3" data-ended={line.name}>
					<p class="text-body text-ink">
						{t.entry.pause.ended(line.name, line.value, line.since)}
					</p>
					{#if line.quote}
						<EvidenceQuote quote={stripMentionSyntax(line.quote)}>
							{t.entry.pause.quoted}
						</EvidenceQuote>
					{:else}
						<p class="text-meta text-muted">{t.entry.pause.unquoted}</p>
					{/if}
				</div>
			{/each}
			{#each names as chip (chip.name)}
				<ProposalFrame
					decided={false}
					byGm={!chip.read}
					class="space-y-2.5 p-3"
					data-pause-name={chip.name}
				>
					<p class="text-body font-semibold text-ink">{t.entry.pause.newName(chip.name)}</p>
					<EvidenceQuote quote={stripMentionSyntax(chip.sentence)}>
						{t.entry.review.sentenceMentions(entryName)}
					</EvidenceQuote>
					<label class="flex items-center gap-2 text-meta text-muted">
						{t.entry.pause.kind}
						<select
							class="h-9 min-w-0 flex-1 rounded-md border-[1.5px] border-line-2 bg-panel px-2 text-body text-ink"
							bind:value={chip.kind}
							onchange={(event) =>
								picked.set(chip.name.toLowerCase(), event.currentTarget.value as EntityKindKey)}
						>
							{#each kinds().browsable() as view (view.key)}
								<option value={view.key}>
									{kinds().label(view.key, t.proposals.diffCard.entityTypeLabel)}
								</option>
							{/each}
						</select>
					</label>
					<div class="flex flex-wrap gap-2">
						<Button
							type="button"
							size="sm"
							busy={busy === chip.name}
							data-pause-create
							onclick={() => void answer(chip, 'accept')}
						>
							{t.entry.review.createEntry}
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={busy !== null}
							onclick={() => void answer(chip, 'reject')}
						>
							{t.entry.review.notAnEntry}
						</Button>
					</div>
				</ProposalFrame>
			{/each}
			{#each made as chip (chip.proposalId)}
				{@const slug = entries.find((entry) => entry.name === chip.name)?.slug}
				<ProposalFrame decided class="space-y-2.5 p-3" data-pause-name={chip.name}>
					<p class="text-body text-ink">
						{t.entry.review.created(chip.name)}
						{#if slug}
							<InlineLink href={resolve(`w/${universeSlug}/e/${slug}`)}>
								{t.entry.review.openIt}
							</InlineLink>
						{/if}
					</p>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={busy !== null}
						data-pause-undo
						onclick={() => void undo(chip)}
					>
						{t.entry.page.undo}
					</Button>
				</ProposalFrame>
			{/each}
			{#if claims.length}
				<ProposalFrame decided={false} class="space-y-2 p-3" data-would-read>
					<p class="text-meta font-semibold text-ink-2">{t.entry.pause.wouldRead}</p>
					{#each claims as claim, i (i)}
						<div class="space-y-1">
							<p class="text-body text-ink">
								{claim.subject}
								{relationWord(t.relationTypeLabel, {
									key: claim.predicateKey,
									direction: 'from',
									label: claim.predicateLabel
								})}
								{claim.object}
							</p>
							<EvidenceQuote quote={stripMentionSyntax(claim.quote)}>
								{t.entry.review.sentenceMentions(entryName)}
							</EvidenceQuote>
						</div>
					{/each}
				</ProposalFrame>
			{/if}
			{#if failure}
				<Notice tone="danger" role="alert">{failure}</Notice>
			{/if}
		</div>
	{/if}
</div>
