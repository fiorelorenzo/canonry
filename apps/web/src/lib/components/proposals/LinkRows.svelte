<script lang="ts">
	/**
	 * LOR-2258: the links a new entry brings, each on its own row with its own choice. One that
	 * quotes the sentence that says it starts ticked, so one accept takes the entry and what the
	 * page says of it; nothing is written without that accept (guardrail 1). What is on is added
	 * right after the entry; what is off stays waiting. A link to an entry still waiting is read
	 * here and chosen on that card.
	 */
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import type { EntryLink } from '#lib/server/entry-links.ts';
	import EvidencePopover from './EvidencePopover.svelte';
	import type { EvidenceView } from './evidence';
	import { sameLink } from './queue.js';

	let {
		links,
		isOn,
		onToggle,
		isOnlyYou,
		onOnlyYou,
		shown,
		sources,
		universeSlug,
		locale,
		headingLevel
	}: {
		links: EntryLink[];
		isOn: (link: EntryLink) => boolean;
		/** Absent where nothing is decided any more. */
		onToggle?: (key: string, on: boolean) => void;
		isOnlyYou: (key: string) => boolean;
		onOnlyYou?: (key: string, on: boolean) => void;
		/** The sources the card already shows: a row repeats none of them. */
		shown: EvidenceView[];
		/** The slug of each entry the evidence quotes, by its id. */
		sources: Record<string, string>;
		universeSlug: string;
		locale: Locale;
		headingLevel: 2 | 3;
	} = $props();

	let t = $derived(messages(locale).proposals.queue);
	let tp = $derived(messages(locale).proposals);
	let predicate = $derived(messages(locale).universe.relations.predicate);
	const kinds = getKindCatalogue();
	const kind = (key: string) => kinds().label(key, tp.diffCard.entityTypeLabel);

	/** Two pages stating one link are one row, with both sources. */
	const rows = $derived(
		Object.values(
			links.reduce<Record<string, EntryLink[]>>((all, link) => {
				(all[sameLink(link)] ??= []).push(link);
				return all;
			}, {})
		)
	);

	const known = $derived(new Set(shown.map((view) => JSON.stringify(view))));
	const own = (group: EntryLink[]) =>
		group.flatMap((link) => link.evidence).filter((view) => !known.has(JSON.stringify(view)));

	/** A reason that only names the file the source under it already names. */
	const namesSource = (link: EntryLink) =>
		[...shown, ...link.evidence].some(
			(view) => 'path' in view.reason && link.rationale.includes(String(view.reason.path))
		);

	/** The second line: what holds the row back, or why, when no source under it says so. */
	function line(link: EntryLink): string {
		if (link.waitingFor) return t.linkWaits(link.waitingFor);
		if (link.evidence.length === 0) return t.linkNoSource;
		return namesSource(link) ? '' : link.rationale;
	}

	/** What a new or wider type brings, opened from the row. */
	function brings(link: EntryLink): string[] {
		return [
			link.inverse ? t.linkInverse(link.inverse) : null,
			link.kinds
				? `${link.kinds.from.map(kind).join(', ')} \u2192 ${link.kinds.to.map(kind).join(', ')}`
				: null,
			...link.traits.map((trait) => predicate.flag[trait as keyof typeof predicate.flag].label)
		].filter((part) => part !== null);
	}

	const opens = (view: EvidenceView) => {
		const slug =
			view.reason.kind === 'entryQuote' ? sources[view.reason.entityId ?? ''] : undefined;
		return slug && view.reason.kind === 'entryQuote'
			? {
					href: resolve(`w/${universeSlug}/e/${slug}`),
					label: messages(locale).entry.audit.open(view.reason.entryName)
				}
			: null;
	};
</script>

<section class="border-t border-line px-5 py-3 md:px-9" data-links>
	<svelte:element this={`h${headingLevel}`} class="text-body font-semibold text-ink">
		{t.links(rows.length)}
	</svelte:element>
	{#if onToggle && links.some((link) => !link.waitingFor)}
		<p class="text-meta text-ink-2">{t.linksHint}</p>
	{/if}
	<ul class="divide-y divide-line">
		{#each rows as group (group[0]!.key)}
			{@const link = group[0]!}
			{@const other = link.isFrom ? link.to : link.from}
			{@const open = link.waitingFor === null && link.evidence.length > 0}
			{@const views = own(group)}
			<li class="py-1.5" data-link={link.key}>
				<label class="flex min-h-11 items-center gap-3 text-body text-ink">
					<input
						type="checkbox"
						class="size-5 flex-none accent-primary"
						checked={isOn(link)}
						disabled={!onToggle || !open}
						onchange={(event) => {
							for (const one of group) onToggle?.(one.key, event.currentTarget.checked);
						}}
					/>
					<span class="flex min-w-0 flex-wrap items-center gap-x-1.5">
						{#if link.isFrom}<span>{link.label}</span>{/if}
						{#if link.otherKind}
							<KindSymbol kind={kinds().root(link.otherKind)} size="sm" />
						{/if}
						<span class="font-semibold">{other}</span>
						{#if !link.isFrom}<span>{link.label}</span>{/if}
					</span>
				</label>
				<div class="pl-8">
					{#if line(link)}
						<p class="text-meta text-ink-2">{line(link)}</p>
					{/if}
					{#if link.type}
						<!-- One press from the tick: what the type is, before it is taken. -->
						<details class="text-meta text-ink-2" data-link-brings={link.type}>
							<summary class="flex min-h-11 w-fit cursor-pointer items-center font-semibold">
								{t.linkTypeSummary(link.type)}
							</summary>
							<!-- A new type is the row's own words under the summary's; another says which. -->
							{#if link.type !== 'new'}
								<p>{t.linkType(link.type, link.label)}</p>
							{/if}
							{#each brings(link) as part, i (i)}
								<p>{part}</p>
							{/each}
						</details>
					{/if}
					{#if views.length > 0}
						<EvidencePopover inline {views} caveat={link.caveat} {opens} {locale} />
					{/if}
					{#if onOnlyYou && isOn(link)}
						<label class="flex min-h-11 items-center gap-2 text-meta text-ink-2">
							<input
								type="checkbox"
								class="size-4 flex-none accent-primary"
								checked={isOnlyYou(link.key)}
								onchange={(event) => {
									for (const one of group) onOnlyYou(one.key, event.currentTarget.checked);
								}}
							/>
							{tp.diffCard.onlyYou}
						</label>
					{/if}
				</div>
			</li>
		{/each}
	</ul>
</section>
