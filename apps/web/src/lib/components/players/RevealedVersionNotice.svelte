<!--
	LOR-1583: an edit to an entry its players know waits for the GM to reveal it again. This says
	so, shows the difference between what they read and what they would, and only inside that
	disclosure offers the one action that publishes it. The action carries the fingerprint of the
	version drawn here, so nothing edited after the GM looked can go out.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		mentionNames,
		pointsAt,
		sentenceKey,
		sentenceSpans,
		stripMentionSyntax
	} from '@canonry/lang';
	import type { PlayersReading, RevealedDrift } from '@canonry/db';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';

	let {
		drift,
		universeSlug,
		locale,
		named = false,
		quiet = false
	}: {
		drift: RevealedDrift;
		universeSlug: string;
		locale: Locale;
		/** Says which entry, for a list of several. */
		named?: boolean;
		/** One line, for the entry's own page. */
		quiet?: boolean;
	} = $props();

	let t = $derived(messages(locale));
	let o = $derived(t.entry.older);
	const kinds = getKindCatalogue();

	/** The items of `of` that `without` does not hold, counting repeats. */
	function missing(of: string[], without: string[]): string[] {
		const left = [...without];
		return of.filter((item) => {
			const at = left.indexOf(item);
			if (at >= 0) left.splice(at, 1);
			return at < 0;
		});
	}

	/** What is said, with the sessions it holds in when it holds only in some. */
	function held(said: string, from: number | null, to: number | null): string {
		return from === null && to === null ? said : `${said} (${o.sessions(from, to)})`;
	}

	function lines(reading: PlayersReading): string[] {
		return [
			...sentenceSpans(reading.text).map((span) => stripMentionSyntax(sentenceKey(span.text))),
			...reading.facts.map((fact) =>
				held(stripMentionSyntax(fact.value), fact.validFrom, fact.validTo)
			),
			...reading.relations.map((relation) =>
				held(
					`${relationWord(t.relationTypeLabel, relation)} ${relation.otherName}`,
					relation.validFrom,
					relation.validTo
				)
			)
		];
	}

	/** The kind as the players read it in that version. */
	const kindWord = (reading: PlayersReading) =>
		reading.kindTranslations[locale] ??
		reading.kindLabel ??
		kinds().label(reading.kindKey, t.proposals.diffCard.entityTypeLabel);

	let removed = $derived(missing(lines(drift.before), lines(drift.after)));
	let added = $derived(missing(lines(drift.after), lines(drift.before)));
	let others = $derived.by(() => {
		const { before, after } = drift;
		const changes: string[] = [];
		if (before.name !== after.name) changes.push(o.name(before.name, after.name));
		if (before.kindKey !== after.kindKey || kindWord(before) !== kindWord(after)) {
			changes.push(o.kind(kindWord(before), kindWord(after)));
		}
		if (before.aliases.join() !== after.aliases.join()) {
			changes.push(o.aliases(before.aliases.join(', '), after.aliases.join(', ')));
		}
		const gained = missing(after.imageIds, before.imageIds).length;
		const lost = missing(before.imageIds, after.imageIds).length;
		if (gained > 0 || lost > 0) changes.push(o.pictures(gained, lost));
		if (before.coverAssetId !== after.coverAssetId) changes.push(o.cover);
		// A name both texts show that leads somewhere else now. One only one text shows is already
		// in the lines that come and go.
		const stillWritten = new Set(mentionNames(before.text));
		for (const written of mentionNames(after.text)) {
			if (!stillWritten.has(written)) continue;
			const was = before.links.find((link) => link.written === written);
			const now = after.links.find((link) => link.written === written);
			if (was?.entityId === now?.entityId) continue;
			changes.push(o.link(written, was?.name ?? null, now?.name ?? null));
		}
		return changes;
	});

	let failure = $state<string | null>(null);
	let pending = $state(false);
</script>

{#snippet changes()}
	<div class="mt-2 flex flex-col gap-3">
		{#if others.length > 0}
			<ul>
				{#each others as change (change)}
					<li>{change}</li>
				{/each}
			</ul>
		{/if}
		{#if removed.length > 0}
			<div>
				<p class="text-meta font-semibold text-muted">{o.removed}</p>
				<ul class="list-disc pl-5">
					{#each removed as line, index (index)}
						<li><del>{line}</del></li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if added.length > 0}
			<div>
				<p class="text-meta font-semibold text-muted">{o.added}</p>
				<ul class="list-disc pl-5">
					{#each added as line, index (index)}
						<li>
							<ins class="no-underline">{line}</ins>
							{#if pointsAt(line, drift.plot ?? [])}
								<span class="block text-meta font-semibold text-warn" data-plot>
									{t.plot.mark}
								</span>
							{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if drift.before.text !== drift.after.text}
			<details>
				<summary
					class="cursor-pointer text-meta focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				>
					{o.whole}
				</summary>
				<p class="mt-2 max-w-measure font-serif whitespace-pre-wrap">
					{stripMentionSyntax(drift.after.text.replace(/^#{1,6}[ \t]+/gm, ''))}
				</p>
			</details>
		{/if}
		<form
			method="POST"
			action="{resolve(`w/${universeSlug}/players`)}?/revealAgain"
			use:enhance={() => {
				pending = true;
				return async ({ result }) => {
					failure =
						result.type === 'success'
							? null
							: result.type === 'failure' && result.data?.revealAgain === 'changed'
								? o.changed
								: o.failed;
					await refreshAll();
					pending = false;
				};
			}}
		>
			<input type="hidden" name="entityId" value={drift.entityId} />
			<input type="hidden" name="fingerprint" value={drift.fingerprint} />
			<Button type="submit" busy={pending}>{o.reveal}</Button>
		</form>
	</div>
{/snippet}

{#if quiet}
	<!-- On the entry's own page it is one line with its action, and no box (LV1). -->
	<div class="text-meta text-ink-2">
		<details>
			<summary
				class="cursor-pointer list-none rounded-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden"
			>
				{drift.claimsOnly ? o.titleClaims : o.title}
				<span class="font-semibold whitespace-nowrap text-ink underline underline-offset-4">
					{o.see}
				</span>
			</summary>
			{@render changes()}
		</details>
		{#if drift.partial}
			<InlineLink href={resolve(`w/${universeSlug}/players/reveal/${drift.slug}`)}>
				{t.reveal.choose}
			</InlineLink>
		{/if}
		{#if drift.fencedSince}
			<p class="mt-1 font-medium text-warn">{o.fenced}</p>
		{/if}
		{#if failure}
			<p class="mt-1 font-medium text-danger" role="alert">{failure}</p>
		{/if}
	</div>
{:else}
	<!-- The GM's own edit waiting on the GM: a plain line, since amber is the Loremaster's (B147). -->
	<ProposalFrame decided={false} byGm class="text-body text-ink-2">
		<p class="font-medium text-ink">
			{#if named}
				<a class="underline" href={resolve(`w/${universeSlug}/e/${drift.slug}`)}>{drift.name}</a>:
			{/if}
			{drift.claimsOnly ? o.titleClaims : o.title}
		</p>
		<!-- Revealed in part: revealing this version adds no sentence, so choosing is its own page. -->
		{#if drift.partial}
			<p class="mt-1">
				<InlineLink href={resolve(`w/${universeSlug}/players/reveal/${drift.slug}`)}>
					{t.reveal.choose}
				</InlineLink>
			</p>
		{/if}
		{#if drift.fencedSince}
			<Notice tone="warn" class="mt-2">{o.fenced}</Notice>
		{/if}
		<details class="mt-1">
			<summary
				class="cursor-pointer text-meta text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
			>
				{o.see}
			</summary>
			{@render changes()}
		</details>
		{#if failure}
			<Notice tone="danger" class="mt-2" role="alert">{failure}</Notice>
		{/if}
	</ProposalFrame>
{/if}
