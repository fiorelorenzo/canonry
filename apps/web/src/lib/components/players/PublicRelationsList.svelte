<script lang="ts">
	import { resolve } from '$app/paths';
	import LazyMiniMap from '#lib/components/map/LazyMiniMap.svelte';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import type { PublicRelationRow } from '@canonry/db';
	import type { ShippedEntityKind } from '@canonry/db/schema';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		relations,
		universeSlug,
		locale,
		entry
	}: {
		relations: PublicRelationRow[];
		universeSlug: string;
		/** The entry these are the relations of, for the small map over the list. */
		entry: { name: string; kind: ShippedEntityKind };
		locale: Locale;
	} = $props();

	let t = $derived(messages(locale));

	/** The entry and the entries beside it, once there are at least two of those. */
	const picture = $derived.by(() => {
		const others = new Map(relations.map((rel) => [rel.other.id, rel.other]));
		if (others.size < 2) return null;
		const ids = [...others.keys()];
		return {
			entries: [
				{ id: 'entry', name: entry.name, kind: entry.kind },
				...[...others.values()].map((other) => ({
					id: other.id,
					name: other.name,
					kind: other.rootKind
				}))
			],
			links: relations.map((rel) => ({
				a: rel.direction === 'from' ? 0 : ids.indexOf(rel.other.id) + 1,
				b: rel.direction === 'from' ? ids.indexOf(rel.other.id) + 1 : 0,
				style: 'written' as const,
				byModel: false,
				read: false,
				words: relationWord(t.relationTypeLabel, rel)
			}))
		};
	});
</script>

<!--
	Only ever fed `PublicRelationRow[]` from `publicEntityBySlug` - already filtered to
	confirmed, non-gm_only relations. A link to the other side always resolves, whether that
	entity is itself full or still a gap (decision E7): the destination decides which page
	renders, not this list.

	Issue #127: `locale` picks the "Known relations" heading and the "(not yet discovered)"
	annotation - both chrome. `rel.other.name` is canon (an entity's name), never touched by
	it. `rel.label`'s own status changed under decision L1 (#196): a universe's own relation
	type is still canon, never touched, but the shipped ten now repaint with `locale` exactly
	like every other chrome string, because their word is interface furniture, not a GM's own
	writing (SPEC.md §17 rule 3, guardrail 1).
-->

{#if relations.length > 0}
	<section class="mt-10">
		<h2 class="mb-3 font-display text-head text-ink">{t.players.relationsHeading}</h2>
		{#if picture}
			<!-- The list under it says the same, with the links to follow. -->
			<!-- The map reads its entries when it mounts, so a changed list is a new map. -->
			{#key picture}
				<LazyMiniMap
					entries={picture.entries}
					links={picture.links}
					label={t.players.relationsHeading}
					ground="panel"
					class="mb-1.5 h-80 rounded-surface bg-panel print:hidden noscript:hidden"
				/>
			{/key}
		{/if}
		<ul class="grid gap-1.5">
			{#each relations as rel (rel.key + rel.other.id)}
				<li class="flex flex-wrap items-center gap-x-2 rounded-lg bg-panel px-4 py-3 text-body">
					<span class="text-muted">
						{relationWord(t.relationTypeLabel, rel)}
					</span>

					<KindSymbol kind={rel.other.rootKind} size="sm" />
					<InlineLink href={resolve(`p/${universeSlug}/${rel.other.slug}`)}>
						{rel.other.name}
					</InlineLink>

					{#if rel.other.status === 'gap'}
						<span class="text-meta text-muted">({t.players.nameOnly})</span>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}
