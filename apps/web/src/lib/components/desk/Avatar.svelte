<!-- An entry's picture, or its kind's shape where it has none. -->
<script lang="ts">
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import type { IndexedEntry } from '#lib/desk/world.ts';
	import { cn } from '#lib/utils/cn.ts';

	let {
		slug,
		entry,
		safe,
		class: className = 'size-10 rounded-md',
		symbol = 'md'
	}: {
		slug: string;
		entry: IndexedEntry;
		/** A picture the players have not seen stays off a covered screen. */
		safe: boolean;
		class?: string;
		symbol?: 'sm' | 'md' | 'lg';
	} = $props();

	const kinds = getKindCatalogue();
	const shown = $derived(entry.coverId && !entry.onlyYou && (!safe || entry.players !== 'none'));
</script>

{#if shown}
	<img
		src="/w/{slug}/e/{entry.slug}/media/{entry.coverId}"
		alt=""
		loading="lazy"
		decoding="async"
		class={cn('shrink-0 bg-panel-2 object-cover object-[50%_20%]', className)}
	/>
{:else}
	<span class={cn('grid shrink-0 place-items-center bg-panel-2', className)}>
		<KindSymbol kind={kinds().root(entry.type)} size={symbol} />
	</span>
{/if}
