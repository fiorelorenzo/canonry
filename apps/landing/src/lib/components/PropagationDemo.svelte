<script lang="ts">
	/**
	 * "The demo as the hero, no copy above it": the whole product pitch is one real,
	 * clickable sequence over the sample world (the canonry product repository's
	 * docs/ux/SAMPLE-WORLD.md, via #lib/sample-world.ts), not a description of one.
	 * Three tabs, freely reorderable, but the diff step's Accept/Reject buttons are
	 * the only thing that ever changes `outcome` - there is no path through this
	 * component that reaches a settled state without that explicit click, which is
	 * guardrail 1 ("propose, never apply") read literally on the one page every
	 * visitor sees before guardrail 1 is ever explained to them. Nothing here calls
	 * an API, a model or a database: it is three objects from sample-world.ts and two
	 * booleans, which is also what makes this page work as a static asset.
	 *
	 * Issue #129: the demo's copy - tab labels, headings, statuses, and the sample
	 * world's own prose - is part of the translation, "the first thing a visitor
	 * reads". `locale` comes from the URL path (`#lib/i18n.ts`), the same source every
	 * other piece of chrome on this site reads from, so the demo never needs a prop.
	 */
	import { page } from '$app/state';
	import { localeFromPathname, type Locale } from '#lib/i18n.ts';
	import { SAMPLE_WORLD } from '#lib/sample-world.ts';

	type Tab = 'edit' | 'plan' | 'diff';
	type Outcome = 'pending' | 'accepted' | 'rejected';

	let activeTab = $state<Tab>('edit');
	let outcome = $state<Outcome>('pending');

	let locale = $derived(localeFromPathname(page.url.pathname));
	let world = $derived(SAMPLE_WORLD[locale]);

	interface DemoCopy {
		ariaLabel: string;
		tabs: Record<Tab, string>;
		savedNoticeBefore: string;
		savedNoticeAfter: string;
		planHeading: (count: number) => string;
		planFooterBefore: string;
		planFooterAfter: string;
		diffBadge: (position: number, total: number) => string;
		evidenceLabel: string;
		removedLabel: string;
		addedLabel: string;
		accept: string;
		reject: string;
		statusAccepted: (entity: string) => string;
		statusRejected: string;
		statusPending: string;
	}

	const COPY: Record<Locale, DemoCopy> = {
		en: {
			ariaLabel: 'Propagation demo steps',
			tabs: { edit: '1. Edit', plan: '2. Plan', diff: '3. Diff & accept' },
			savedNoticeBefore: 'Saved. Open \u201c',
			savedNoticeAfter: '\u201d to see what it touches.',
			planHeading: (count) => `This change touches ${count} entries`,
			planFooterBefore: 'Cap ~10 entries per plan. Open \u201c',
			planFooterAfter: '\u201d to review one.',
			diffBadge: (position, total) => `entry ${position} of ${total}`,
			evidenceLabel: 'Evidence:',
			removedLabel: 'Removed:',
			addedLabel: 'Added:',
			accept: 'Accept',
			reject: 'Reject',
			statusAccepted: (entity) => `Accepted, added to ${entity}'s revision history`,
			statusRejected: 'Rejected, one-word reason recorded',
			statusPending: 'Awaiting your review'
		},
		it: {
			ariaLabel: 'Passaggi della demo di propagazione',
			tabs: { edit: '1. Modifica', plan: '2. Piano', diff: '3. Differenze e conferma' },
			savedNoticeBefore: 'Salvato. Apri \u00ab',
			savedNoticeAfter: '\u00bb per vedere cosa tocca.',
			planHeading: (count) => `Questa modifica tocca ${count} voci`,
			planFooterBefore: 'Limite di circa 10 voci per piano. Apri \u00ab',
			planFooterAfter: '\u00bb per rivederne una.',
			diffBadge: (position, total) => `voce ${position} di ${total}`,
			evidenceLabel: 'Prova:',
			removedLabel: 'Rimosso:',
			addedLabel: 'Aggiunto:',
			accept: 'Accetta',
			reject: 'Rifiuta',
			statusAccepted: (entity) => `Accettato, aggiunto allo storico delle revisioni di ${entity}`,
			statusRejected: 'Rifiutato, motivo di una parola registrato',
			statusPending: 'In attesa della tua revisione'
		}
	};
	let t = $derived(COPY[locale]);

	const tabs: Tab[] = ['edit', 'plan', 'diff'];

	function statusText(o: Outcome, copy: DemoCopy, entity: string): string {
		if (o === 'accepted') return copy.statusAccepted(entity);
		if (o === 'rejected') return copy.statusRejected;
		return copy.statusPending;
	}
</script>

<div class="overflow-hidden rounded-xl border border-line-2 bg-panel-2">
	<div role="tablist" aria-label={t.ariaLabel} class="flex flex-wrap gap-2 p-4 pb-0">
		{#each tabs as tabId (tabId)}
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === tabId}
				class={[
					'rounded-md px-3 py-1.5 text-body font-medium transition-colors',
					activeTab === tabId
						? 'bg-primary text-primary-foreground'
						: 'border border-line-2 text-ink-2 hover:bg-panel'
				]}
				onclick={() => (activeTab = tabId)}
			>
				{t.tabs[tabId]}
			</button>
		{/each}
	</div>

	<!-- Issue #22: these panel titles are `h2`, not `h3`. The two home pages that render
	     this demo now open with a real `h1` (the one-line descriptor), and this is the
	     first level under it, so `h3` here would skip a level and trade one axe finding
	     for another (`heading-order`). Same classes either way, so the same pixels. -->
	<div class="p-4">
		{#if activeTab === 'edit'}
			<div class="rounded-lg border border-line bg-panel p-4" data-demo-step="edit">
				<header class="mb-2 flex items-center justify-between gap-3">
					<h2 class="font-serif text-title font-semibold text-ink">{world.edit.entity}</h2>
					<span
						class="rounded-full bg-panel-2 px-1.5 py-0.5 font-mono text-meta text-muted uppercase"
					>
						{world.edit.entityType}
					</span>
				</header>
				<!-- Issue #21: the sentence the GM has just written is the sentence in question,
				     so it wears the selection highlight (RD3). It is the human's own text, so no
				     amber and no dashed line: nothing here is proposed. -->
				<p class="max-w-measure font-serif text-prose text-ink">
					<span class="highlight-selected">{world.edit.after}</span>
				</p>
				<p class="mt-3 text-meta text-muted">
					{t.savedNoticeBefore}{t.tabs.plan}{t.savedNoticeAfter}
				</p>
			</div>
		{:else if activeTab === 'plan'}
			<div class="rounded-lg border border-line bg-panel p-4" data-demo-step="plan">
				<h2 class="mb-3 text-title font-semibold text-ink">
					{t.planHeading(world.plan.length)}
				</h2>
				<ul class="flex flex-col gap-2">
					{#each world.plan as row (row.entity)}
						<li class="flex flex-wrap items-baseline gap-2 text-body">
							<span class="font-medium text-ink">{row.entity}</span>
							<span class="text-ink-2">{row.why}</span>
						</li>
					{/each}
				</ul>
				<p class="mt-3 text-meta text-muted">
					{t.planFooterBefore}{t.tabs.diff}{t.planFooterAfter}
				</p>
			</div>
		{:else}
			<div class="rounded-lg border border-line bg-panel p-4" data-demo-step="diff">
				<header class="mb-2 flex items-start justify-between gap-3">
					<h2 class="font-serif text-title font-semibold text-ink">{world.diff.entity}</h2>
					<span
						class="rounded-full bg-panel-2 px-1.5 py-0.5 font-mono text-meta text-muted uppercase"
					>
						{t.diffBadge(world.diff.position, world.diff.total)}
					</span>
				</header>
				<p class="mb-3 text-meta text-muted">{t.evidenceLabel} {world.diff.evidence}</p>
				<!-- Issue #21: this is the product's own proposal diff, copied from
				     `ProposalDiffCard.svelte` in apps/web. RD3: what is proposed is dashed amber,
				     colour and line together; removal is carried by a strikethrough. Strike and
				     dashes are shape rather than colour, so the two sr-only labels are what a
				     screen reader gets instead. -->
				<div class="mb-3 max-w-measure font-serif text-prose">
					<p class="mb-1.5 border-l-2 border-dashed border-lore-line py-0.5 pr-2 pl-3">
						<!-- The trailing space is an entity because a mustache holding a string literal
						     is a lint error, and without it a screen reader runs the label into the
						     sentence. -->
						<span class="sr-only">{t.removedLabel}&#32;</span>
						<span class="text-muted line-through decoration-[1.5px]">{world.diff.removed}</span>
					</p>
					<p class="border-l-2 border-dashed border-lore-line py-0.5 pr-2 pl-3">
						<span class="sr-only">{t.addedLabel}&#32;</span>
						<span class="line-proposed text-ink">{world.diff.added}</span>
					</p>
				</div>

				{#if outcome === 'pending'}
					<div class="flex flex-wrap items-center gap-2">
						<button
							type="button"
							class="rounded-md bg-primary px-3 py-1.5 text-body font-medium text-primary-foreground hover:bg-primary-hover"
							onclick={() => (outcome = 'accepted')}
						>
							{t.accept}
						</button>
						<button
							type="button"
							class="rounded-md border border-line-2 px-3 py-1.5 text-body text-ink-2 hover:bg-panel-2"
							onclick={() => (outcome = 'rejected')}
						>
							{t.reject}
						</button>
						<span class="text-meta text-muted" data-demo-status>
							{statusText(outcome, t, world.diff.entity)}
						</span>
					</div>
				{:else}
					<span
						class={[
							'inline-block rounded-full px-2 py-0.5 font-mono text-meta',
							outcome === 'accepted' ? 'bg-ok-bg text-ok' : 'bg-danger-bg text-danger'
						]}
						data-demo-status
					>
						{statusText(outcome, t, world.diff.entity)}
					</span>
				{/if}
			</div>
		{/if}
	</div>
</div>
