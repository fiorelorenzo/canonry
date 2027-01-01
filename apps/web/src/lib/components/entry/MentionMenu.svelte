<script lang="ts">
	/**
	 * B2 = C's resolve menu: opens the same way whether `[[` or `@` triggered it, and a
	 * pick always inserts the canonical `[[Name]]` form. No "create new entity" row here on
	 * purpose - auto-creating an entity from a menu pick is guardrail 1 broken.
	 */
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { KindedTarget } from '#lib/markdown.ts';
	import { aliasList } from '#lib/aliasLabel.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';

	let {
		id,
		query,
		matches,
		highlightedIndex,
		onSelect,
		locale
	}: {
		id: string;
		query: string;
		matches: KindedTarget[];
		highlightedIndex: number;
		onSelect: (target: KindedTarget) => void;
		locale: Locale;
	} = $props();
	let t = $derived(messages(locale));
</script>

<div class="amenu w-full rounded-lg bg-popover p-1.5 text-popover-foreground float-edge">
	{#if matches.length === 0}
		<p class="px-3 py-2 text-meta text-muted">
			{t.entry.mentionMenu.noMatchBefore(query)} <code>]]</code>
			{t.entry.mentionMenu.noMatchAfter}
		</p>
	{:else}
		<ul
			{id}
			role="listbox"
			aria-label={t.entry.mentionMenu.ariaLabel}
			class="max-h-56 overflow-y-auto"
		>
			{#each matches as target, i (target.slug)}
				<!-- The caret stays in the text: the keys move the choice, the pointer picks it. -->
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<li
					id="{id}-{i}"
					role="option"
					aria-selected={i === highlightedIndex}
					class="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-body hover:bg-panel-2 aria-selected:bg-panel-2"
					onmousedown={(event) => event.preventDefault()}
					onclick={() => onSelect(target)}
				>
					{#if target.kind}
						<KindSymbol kind={target.kind} size="sm" />
					{/if}
					<span class="min-w-0 flex-1 truncate font-semibold text-ink">{target.name}</span>
					{#if target.aliases.length > 0}
						<span class="max-w-[45%] truncate text-meta text-muted">
							{t.entry.mentionMenu.aliasLabel(aliasList(target.aliases))}
						</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</div>
