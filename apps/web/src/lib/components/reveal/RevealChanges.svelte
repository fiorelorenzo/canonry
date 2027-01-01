<!--
	LOR-1583: what a reveal changes in what players already read, beside the ticks for what is new
	to them: the links and facts that come and go, and what the entry is called or shows now.
-->
<script lang="ts">
	import { mentionNames, stripMentionSyntax } from '@canonry/lang';
	import type { PlayersReading, RevealedDrift } from '@canonry/db';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';

	let { drift, locale }: { drift: RevealedDrift; locale: Locale } = $props();

	let t = $derived(messages(locale));
	let o = $derived(t.reveal.changes);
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

	/** The facts and links of a reading. Its sentences are the list beside this one. */
	function claimLines(reading: PlayersReading): string[] {
		return [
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

	let removed = $derived(missing(claimLines(drift.before), claimLines(drift.after)));
	let added = $derived(missing(claimLines(drift.after), claimLines(drift.before)));
	let others = $derived.by(() => {
		const { before, after } = drift;
		const changes: string[] = [];
		if (before.kindKey !== after.kindKey || kindWord(before) !== kindWord(after)) {
			changes.push(o.kind(kindWord(before), kindWord(after)));
		}
		if (before.aliases.join() !== after.aliases.join()) {
			changes.push(o.aliases(before.aliases.join(', '), after.aliases.join(', ')));
		}
		// A new cover they do not have is a picture to tick.
		if (
			before.coverAssetId !== after.coverAssetId &&
			(after.coverAssetId === null || before.imageIds.includes(after.coverAssetId))
		) {
			changes.push(o.cover);
		}
		// A name both texts show that leads somewhere else now.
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
</script>

{#if others.length + removed.length + added.length > 0}
	<section class="text-body text-ink-2">
		<h2 class="font-display text-head text-ink">{o.heading}</h2>
		{#if others.length > 0}
			<ul class="mt-2">
				{#each others as change (change)}
					<li>{change}</li>
				{/each}
			</ul>
		{/if}
		{#if removed.length > 0}
			<p class="mt-2 text-meta font-semibold text-muted">{o.removed}</p>
			<ul class="list-disc pl-5">
				{#each removed as line, index (index)}
					<li><del>{line}</del></li>
				{/each}
			</ul>
		{/if}
		{#if added.length > 0}
			<p class="mt-2 text-meta font-semibold text-muted">{o.added}</p>
			<ul class="list-disc pl-5">
				{#each added as line, index (index)}
					<li><ins class="no-underline">{line}</ins></li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}
