<!--
	LOR-2287: the entries this person opened lately, as many whole rows as the rail has height for.
-->
<script lang="ts">
	import type { RecentEntry } from '@canonry/db';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';

	let { slug, recents, locale }: { slug: string; recents: RecentEntry[]; locale: Locale } =
		$props();

	const t = $derived(messages(locale).shell.sidebar);
	const kinds = getKindCatalogue();

	/** The caption and one row with its gap, in pixels, as the classes below draw them. */
	const CAPTION = 36;
	const ROW = 42;
	let height = $state<number | null>(null);
	// Unmeasured, on the server's page, all are drawn and the box clips them.
	const shown = $derived(
		height === null ? recents : recents.slice(0, Math.max(0, Math.floor((height - CAPTION) / ROW)))
	);
</script>

<div
	class="min-h-0 flex-1 overflow-hidden rail-closed:hidden"
	bind:clientHeight={null, (h) => (height = h ?? null)}
>
	{#if shown.length}
		<h2 id="rail-recents" class="h-9 px-3 pt-3 text-meta font-semibold text-muted">
			{t.recents}
		</h2>
		<ul class="flex flex-col gap-0.5" aria-labelledby="rail-recents">
			{#each shown as entry (entry.slug)}
				{@const href = resolve(`w/${slug}/e/${entry.slug}`)}
				<li>
					<!-- eslint-disable svelte/no-navigation-without-resolve -- a resolve() result -->
					<a
						{href}
						aria-current={page.url.pathname === href ? 'page' : undefined}
						class="flex h-10 items-center gap-3 rounded-md px-3 font-serif text-body text-ink hover:bg-frame"
					>
						<KindSymbol kind={kinds().root(entry.kind)} size="sm" />
						<span class="min-w-0 flex-1 truncate">{entry.name}</span>
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</li>
			{/each}
		</ul>
	{/if}
</div>
