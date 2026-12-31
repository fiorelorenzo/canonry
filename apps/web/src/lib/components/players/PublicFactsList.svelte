<!--
	Only ever fed the facts `loadPublicEntity` serves - each already carries its own
	confirmed revelation. A fact finer than the entry itself is the point of E5's kind='fact'
	granularity: the party can know Aldric was dismissed without the rest of his entry.

	Issue #127: `locale` picks the "What's known" heading; every `fact.statement` is canon,
	extracted from the entry's own body, so it is never touched by `locale`.
-->
<script lang="ts">
	import type { PublicFactRow } from '@canonry/db';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { stripMentionSyntax } from '#lib/markdown.ts';

	let { facts, locale }: { facts: Pick<PublicFactRow, 'id' | 'statement'>[]; locale: Locale } =
		$props();
	let t = $derived(messages(locale));
</script>

{#if facts.length > 0}
	<section class="mt-10">
		<h2 class="mb-3 font-display text-head text-ink">{t.players.factsHeading}</h2>
		<ul class="grid gap-1.5">
			{#each facts as fact (fact.id)}
				<li class="rounded-lg bg-panel px-4 py-3 text-body text-ink-2">
					{stripMentionSyntax(fact.statement)}
				</li>
			{/each}
		</ul>
	</section>
{/if}
