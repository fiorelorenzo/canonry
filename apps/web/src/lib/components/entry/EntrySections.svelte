<script module lang="ts">
	/** B4 = B, facts on demand: every section starts closed, and the page opens the one that is
	 * asked for. Exported because the entry page owns the state. */
	export const DEFAULT_SECTIONS_OPEN = {
		facts: false,
		history: false,
		audit: false
	};
</script>

<script lang="ts">
	/**
	 * LOR-2237: everything about an entry that is not its text or its links, quiet and in one
	 * order, under the text: who can see it, then what does not add up (first when there is
	 * something), the facts and the history. The pictures are above, with the text (LOR-2263). Each
	 * collapsible section says how many it holds. Native `<details>`, so a section opens with no
	 * script and carries an id the page can scroll to.
	 */
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';
	import type { AuthorKind, EntityVisibility } from '@canonry/db/schema';
	import FactsPanel, { type FactRow } from './FactsPanel.svelte';
	import AuditFlagsPanel from '../audit/AuditFlagsPanel.svelte';
	import type { FlagView } from '../audit/flag-view.js';
	import EntryVisibilityControl from './EntryVisibilityControl.svelte';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';

	export type SectionId = 'facts' | 'history' | 'audit';
	export type SectionOpenState = Record<SectionId, boolean>;

	let {
		universeSlug,
		onPlayersView,
		facts,
		notReadYet,
		history,
		activeFactId,
		onFactToggle,
		entrySlug,
		audit,
		revealedIn,
		entityId,
		visibility,
		locale,
		open = $bindable({ ...DEFAULT_SECTIONS_OPEN })

		/** Issue #530 (round eighteen, GM half): the entry page's own `revealedIn` -
		 * `latestEntityRevelation`'s answer, passed straight through. `null` for an
		 * entity nothing has confirmed an 'entity' revelation for yet. */
	}: {
		universeSlug: string;
		onPlayersView: () => void;
		facts: FactRow[];
		notReadYet: boolean;
		/** How many versions the entry has and the last of them; the history view has the rest. */
		history: {
			count: number;
			last: { at: Date; authorKind: AuthorKind; authorName: string | null } | undefined;
		};
		activeFactId: string | null;
		onFactToggle: (fact: FactRow) => void;
		entrySlug: string;
		audit: FlagView[];
		revealedIn: {
			confirmedAt: string | Date;
			sessionName: string | null;
			/** Only some of its sentences were revealed (LOR-1601). */
			partial: boolean;
		} | null;
		entityId: string;
		visibility: EntityVisibility;
		locale: Locale;
		open?: SectionOpenState;
	} = $props();
	let t = $derived(messages(locale));

	// Issue #530: `confirmedAt` crosses the server/client boundary as a
	// `Date` (SvelteKit's devalue), but this component takes `string | Date` so a caller
	// serializing through a plain fetch stays valid too.
	function asDate(value: string | Date): Date {
		return typeof value === 'string' ? new Date(value) : value;
	}
	let revealedInLabel = $derived(
		revealedIn
			? (revealedIn.partial ? t.entry.sections.revealedInPart : t.entry.sections.revealedIn)(
					revealedIn.sessionName ?? t.universe.players.sessionUnknown,
					dateFormat(locale, { dateStyle: 'medium' }).format(asDate(revealedIn.confirmedAt))
				)
			: t.entry.sections.notRevealed
	);

	const flaggedAtFirst = untrack(() => audit.length > 0);
	let sections = $derived.by(() => {
		const audited = { id: 'audit' as const, label: t.entry.sections.audit, count: audit.length };
		const rest = [
			{ id: 'facts' as const, label: t.entry.sections.facts, count: facts.length },
			{ id: 'history' as const, label: t.entry.sections.history, count: history.count }
		];
		// What does not add up comes first when there is something to check, and stays where it
		// was once checked, so that its way back is under the hand that just answered.
		return flaggedAtFirst || audit.length > 0 ? [audited, ...rest] : [...rest, audited];
	});
</script>

<div
	class="overflow-hidden rounded-surface bg-panel"
	aria-label={t.entry.sections.ariaLabel}
	role="group"
>
	<div class="p-5 md:p-7">
		<!-- Issue #530 (round eighteen, GM half): the entry's own "learned in" line, and the way to
			see the entry as the players do. -->
		<div
			id="entry-players"
			tabindex="-1"
			class="scroll-mt-4 rounded-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
		>
			<h2 class="mb-1 text-title font-semibold text-ink">{t.entry.page.players}</h2>
			<p class="mb-1 text-body text-ink-2">{revealedInLabel}</p>
			{#if visibility !== 'gm_only'}
				<p class="mb-2 text-body">
					<InlineLink href={resolve(`w/${universeSlug}/players/reveal/${entrySlug}`)}>
						{t.reveal.choose}
					</InlineLink>
				</p>
			{/if}
			<div class="mb-3">
				<EntryVisibilityControl
					{universeSlug}
					{entityId}
					{visibility}
					revealed={revealedIn !== null}
					{locale}
				/>
			</div>
			<Button type="button" variant="secondary" size="sm" onclick={onPlayersView}>
				<EyeIcon aria-hidden="true" />
				{t.entry.page.seeAsPlayers}
			</Button>
		</div>
	</div>

	{#each sections as section (section.id)}
		<details
			id={`entry-detail-${section.id}`}
			class="scroll-mt-4 border-t border-line"
			bind:open={open[section.id]}
		>
			<summary
				class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-5 text-body font-semibold text-ink hover:bg-panel-2 focus-visible:-outline-offset-2 md:px-7 [&::-webkit-details-marker]:hidden"
			>
				<span>{section.label}</span>
				<span class="text-meta font-normal text-muted">{section.count}</span>
				<ChevronDownIcon
					aria-hidden="true"
					class={[
						'ml-auto size-4 text-muted transition-transform',
						open[section.id] && 'rotate-180'
					]}
				/>
			</summary>
			<div class="px-5 pt-1 pb-5 md:px-7">
				{#if section.id === 'facts'}
					<FactsPanel
						{universeSlug}
						{facts}
						{notReadYet}
						{activeFactId}
						onToggle={onFactToggle}
						{locale}
					/>
				{:else if section.id === 'history'}
					{#if history.last}
						<p class="mb-1 text-body text-ink-2">
							{t.entry.history.summary(
								history.count,
								history.last.authorName,
								dateFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(
									history.last.at
								)
							)}
						</p>
						<InlineLink href={resolve(`w/${universeSlug}/e/${entrySlug}/history`)}>
							{t.entry.history.open}
						</InlineLink>
					{:else}
						<EmptyState
							kind="derived"
							message={t.entry.history.empty}
							explanation={t.entry.history.explanation}
						/>
					{/if}
				{:else}
					<AuditFlagsPanel flags={audit} {universeSlug} {locale} />
				{/if}
			</div>
		</details>
	{/each}
</div>
