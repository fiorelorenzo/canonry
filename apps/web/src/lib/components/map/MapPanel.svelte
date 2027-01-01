<script lang="ts">
	/**
	 * LOR-1273: the list beside the map, and the whole of it for a keyboard, a screen reader or
	 * a phone. An entry and its links, or the line between two entries with what each link on it
	 * stands on (guardrail 3). Every name moves the map to that entry.
	 */
	import { resolve } from '$app/paths';
	import WhyIcon from '@lucide/svelte/icons/circle-question-mark';
	import { tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import RelationChain from '#lib/components/entry/RelationChain.svelte';
	import { intervalSummary } from '#lib/components/entry/interval-summary.ts';
	import EvidencePopover from '#lib/components/proposals/EvidencePopover.svelte';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { claimHoldsAt } from '@canonry/db/schema';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { LineStyle, MapData, MapLink } from '@canonry/map';
	import { MENTION_KEY, type LinkDetail } from '#lib/map/link-detail.ts';
	import LineMark from './LineMark.svelte';

	let {
		map,
		links,
		selected,
		pair,
		session,
		universeSlug,
		locale,
		centrable,
		onnode,
		onpair
	}: {
		map: MapData;
		/** The links of the session shown. */
		links: MapLink[];
		selected: number;
		pair: [number, number] | null;
		session: number | null;
		universeSlug: string;
		locale: Locale;
		/** Whether the map can be drawn round this entry: among the places nothing is centred. */
		centrable: boolean;
		onnode: (index: number) => void;
		onpair: (pair: [number, number] | null) => void;
	} = $props();

	const t = $derived(messages(locale).map);
	const kindName = $derived(messages(locale).universe.kinds.entityTypeLabel);
	const relations = $derived(messages(locale).entry.relations);
	const relationLabels = $derived(messages(locale).relationTypeLabel);
	const node = $derived(map.nodes[selected]!);
	const STYLES: LineStyle[] = ['written', 'proposed', 'derived'];

	// A press here replaces what holds the pressed button, so focus is taken to what replaced
	// it: a keyboard keeps its place and a screen reader says where it is.
	let root: HTMLDivElement | undefined = $state();
	let entryTitle: HTMLHeadingElement | undefined = $state();
	let lineTitle: HTMLHeadingElement | undefined = $state();
	export const focusTitle = () => entryTitle?.focus();
	async function choose(index: number) {
		onnode(index);
		await tick();
		focusTitle();
	}
	async function openLine(next: [number, number]) {
		onpair(next);
		await tick();
		lineTitle?.focus();
	}
	async function closeLine([a, b]: [number, number]) {
		onpair(null);
		await tick();
		const why = root?.querySelector<HTMLElement>(`[data-why="${a} ${b}"], [data-why="${b} ${a}"]`);
		(why ?? entryTitle)?.focus();
	}

	/** How many links of a kind are listed before the rest are asked for: the most linked entry
	 * of a large world has hundreds. */
	const SHOWN = 12;
	const all = new SvelteSet<string>();
	async function more(button: HTMLElement, key: string) {
		const list = button.previousElementSibling;
		all.add(key);
		await tick();
		// The button is gone with what it asked for: the keyboard goes to the first it brought.
		list?.children[SHOWN]?.querySelector('button')?.focus();
	}

	const mine = $derived(
		links
			.filter((link) => link.a === selected || link.b === selected)
			.map((link) => ({ link, other: link.a === selected ? link.b : link.a }))
			.sort((x, y) => map.nodes[x.other]!.name.localeCompare(map.nodes[y.other]!.name, locale))
	);
	const wordFor = (key: string, label: string) =>
		relationWord(relationLabels, { key, label, direction: 'from' });
	const word = (link: MapLink) =>
		wordFor(map.predicates[link.p]!.key, map.predicates[link.p]!.label);

	/** The open line, fetched when it opens; the pair's names say which answer is current. */
	const ends = $derived(pair ? [map.nodes[pair[0]]!, map.nodes[pair[1]]!] : null);
	const address = $derived(
		ends
			? `${resolve(`w/${universeSlug}/map/link`)}?a=${encodeURIComponent(ends[0]!.slug)}&b=${encodeURIComponent(ends[1]!.slug)}`
			: null
	);
	let attempt = $state(0);
	const detail = $derived.by(() => {
		void attempt;
		if (!address) return null;
		return fetch(address).then(async (response) => {
			if (!response.ok) throw new Error(String(response.status));
			return ((await response.json()) as { links: LinkDetail[] }).links;
		});
	});
	/** RD3's order, and only what holds at the session shown. */
	const held = (found: LinkDetail[]) =>
		found
			.filter((link) => claimHoldsAt({ validFrom: link.from, validTo: link.to }, session))
			.sort((a, b) => STYLES.indexOf(a.style) - STYLES.indexOf(b.style));
	const when = (link: LinkDetail) =>
		intervalSummary(relations, {
			validFrom: link.from,
			validTo: link.to,
			validLabel: link.validLabel
		});
</script>

{#snippet entryName(index: number)}
	<!-- Its press reaches past the line of text, without making the row taller. -->
	<button
		type="button"
		class="relative inline cursor-pointer text-left font-semibold text-ink underline decoration-line-2 underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-3 hover:decoration-ink"
		onclick={() => void choose(index)}
	>
		{map.nodes[index]!.name}
	</button>
{/snippet}

<div bind:this={root}>
	{#if ends && pair}
		<section aria-labelledby="map-line-title" class="flex flex-col gap-3">
			<Button variant="ghost" class="h-11 self-start" onclick={() => void closeLine(pair)}>
				{t.back}
			</Button>
			<h2
				bind:this={lineTitle}
				id="map-line-title"
				tabindex="-1"
				class="rounded-sm text-title font-semibold text-ink"
			>
				{t.between(ends[0]!.name, ends[1]!.name)}
			</h2>
			{#await detail}
				<p class="text-body text-muted" role="status">{t.loading}</p>
			{:then found}
				<ul class="flex flex-col gap-4">
					{#each held(found ?? []) as link (link.id)}
						<li class="flex flex-col gap-1.5 border-t border-line pt-3 text-body" data-map-link>
							<p class="text-ink">
								<InlineLink href={resolve(`w/${universeSlug}/e/${link.subject.slug}`)}>
									{link.subject.name}
								</InlineLink>
								{wordFor(link.key, link.label)}
								<InlineLink href={resolve(`w/${universeSlug}/e/${link.object.slug}`)}>
									{link.object.name}
								</InlineLink>
							</p>
							<p class="flex flex-wrap items-center gap-x-2 text-meta text-muted">
								<LineMark style={link.style} byModel={link.byModel} />
								<!-- A name in a text is deduced by no rule: its sentence says what it is. -->
								{#if link.key !== MENTION_KEY}<span>{t.style[link.style]}</span>{/if}
								{#if link.sourceKind === 'reading'}<span>· {t.read}</span>{/if}
								{#if when(link)}<span>· {when(link)}</span>{/if}
							</p>
							{#if link.sentence}
								<EvidenceQuote quote={link.sentence.text}>
									<InlineLink href={resolve(`w/${universeSlug}/e/${link.sentence.entry.slug}`)}>
										{link.sentence.entry.name}
									</InlineLink>
								</EvidenceQuote>
							{/if}
							{#if link.chain}
								<RelationChain
									chain={link.chain}
									{universeSlug}
									{locale}
									label={`${link.subject.name} ${wordFor(link.key, link.label)} ${link.object.name}`}
								/>
							{/if}
							{#if link.evidence && link.evidence.views.length > 0}
								<EvidencePopover
									views={link.evidence.views}
									caveat={link.evidence.caveat}
									{locale}
								/>
							{:else if !link.sentence && !link.chain && link.key !== MENTION_KEY}
								<p class="text-meta text-muted">
									{link.sourceKind === 'gm' ? t.asserted : t.noSentence}
								</p>
							{/if}
							{#if link.style === 'proposed'}
								<InlineLink href={resolve(`w/${universeSlug}/proposals`)}>{t.decide}</InlineLink>
							{/if}
						</li>
					{:else}
						<li class="text-body text-muted">{t.noLinksHere}</li>
					{/each}
				</ul>
			{:catch}
				<p class="text-body text-danger" role="alert">{t.failed}</p>
				<Button variant="secondary" class="h-11 self-start" onclick={() => attempt++}>
					{t.retry}
				</Button>
			{/await}
		</section>
	{:else}
		<section aria-labelledby="map-entry-title" class="flex flex-col gap-3">
			<div class="flex items-center gap-3">
				<KindSymbol kind={node.kind} label={kindName(node.kind)} here />
				<h2
					bind:this={entryTitle}
					id="map-entry-title"
					tabindex="-1"
					class="min-w-0 rounded-sm font-serif text-title font-semibold text-ink"
				>
					{node.name}
				</h2>
			</div>
			<div class="flex flex-wrap gap-2">
				<Button
					variant="ghost"
					class="h-11 rounded-xl bg-frame"
					href={resolve(`w/${universeSlug}/e/${node.slug}`)}
				>
					{t.openEntry}
				</Button>
				{#if centrable && selected !== map.center}
					<Button variant="ghost" class="h-11" href="?entry={encodeURIComponent(node.slug)}">
						{t.centreHere}
					</Button>
				{/if}
			</div>
			<p class="text-meta text-muted">{t.links(mine.length)}</p>
			{#each STYLES as style (style)}
				{@const group = mine.filter((each) => each.link.style === style)}
				{#if group.length > 0}
					<div>
						<h3 class="flex items-center gap-2 text-meta font-semibold text-muted">
							<LineMark {style} byModel={group.some((each) => each.link.byModel)} />
							{t.style[style]}
						</h3>
						<ul class="flex flex-col">
							{#each all.has(`${selected} ${style}`) ? group : group.slice(0, SHOWN) as { link, other } (`${link.a} ${link.b} ${link.p} ${link.from} ${link.to}`)}
								<li
									class="group flex min-h-13 items-center gap-2 border-b border-line py-1 text-body"
								>
									<KindSymbol
										kind={map.nodes[other]!.kind}
										label={kindName(map.nodes[other]!.kind)}
										size="sm"
									/>
									<p class="min-w-0 flex-1 text-ink-2">
										{#if link.a === selected}
											{word(link)}
											{@render entryName(other)}
										{:else if map.predicates[link.p]!.key === MENTION_KEY}
											{messages(locale).entry.page.namedBy}
											{@render entryName(other)}
										{:else}
											{@render entryName(other)}
											{word(link)}
											{node.name}
										{/if}
										{#if link.read}<span class="text-meta text-muted">({t.read})</span>{/if}
									</p>
									<!-- Quiet until the row is pointed at or reached; always there for a finger. -->
									<button
										type="button"
										class="relative -mr-2 grid size-8 shrink-0 cursor-pointer place-items-center rounded-xl text-ink-2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 after:absolute after:-inset-1.5 hover:bg-frame focus-visible:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100"
										aria-label={t.whyFor(
											`${map.nodes[link.a]!.name} ${word(link)} ${map.nodes[link.b]!.name}`
										)}
										title={t.why}
										data-why="{link.a} {link.b}"
										onclick={() => void openLine([link.a, link.b])}
									>
										<WhyIcon aria-hidden="true" class="size-4" />
									</button>
								</li>
							{/each}
						</ul>
						{#if group.length > SHOWN && !all.has(`${selected} ${style}`)}
							<button
								type="button"
								class="min-h-11 cursor-pointer rounded-xl text-meta font-semibold text-muted hover:text-ink"
								onclick={(event) => void more(event.currentTarget, `${selected} ${style}`)}
							>
								{t.more(group.length - SHOWN)}
							</button>
						{/if}
					</div>
				{/if}
			{/each}
			{#if mine.length === 0}
				<p class="text-body text-muted">{t.noLinksHere}</p>
			{/if}
		</section>
	{/if}
</div>
