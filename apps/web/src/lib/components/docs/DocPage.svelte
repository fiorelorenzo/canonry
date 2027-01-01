<script lang="ts">
	/** Shared chrome for a standalone prose document (issues #109, #110): the way back up,
	 * a title, and a body column held to the same comfortable measure the
	 * entry body uses (`--container-measure`, `EntryProse.svelte`). Text documents
	 * rather than app surfaces, so the body keeps its own light wrapper, but the
	 * landmark and the page title now come from the shared shell and control layer:
	 * `AppShell.svelte` (#104) already renders the one `<main id="main">` for every
	 * route including this one, and the sidebar it renders alongside makes a
	 * hand-rolled "back to X" link redundant. #147 dropped both from here rather
	 * than leave a second landmark and a link nothing needs any more, and the
	 * title block now renders through `Page`'s band from the control layer
	 * instead of its own markup.
	 *
	 * The body selectors below mirror `EntryProse.svelte`'s hand-rolled prose rules
	 * rather than Tailwind Typography's `prose` class: the entry body deliberately
	 * skips that plugin's own colour palette in favour of this design system's
	 * tokens, and a docs page reads oddly next to canon prose if it looks different.
	 *
	 * Issue #491: what #147 removed was a *second* landmark, which was right for a
	 * signed-in reader and wrong for everybody else. `AppShell` only renders its
	 * `<main id="main">` once there is a session, and none of the routes drawn through
	 * this component carries an auth guard (`/docs`, its three subpages, `/privacy`),
	 * so a signed-out visitor, which is exactly who reads a privacy page or a guide,
	 * landed on a document with no main landmark at all. The wrapper below picks
	 * whichever tag the shell is not already supplying, the same conditional #474 used
	 * for the dev galleries, so there is always exactly one and never two.
	 */
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import Breadcrumb from '#lib/components/ui/page/Breadcrumb.svelte';
	import { Page, type Crumb } from '#lib/components/ui/page/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		title,
		crumbs,
		lead,
		plain = false,
		contents = false,
		children
	}: {
		title: string;
		crumbs?: Crumb[];
		/** What sits between the title and the text, such as the list of sources. */
		lead?: Snippet;
		/** The body is not prose (a list of places), so it takes no prose styles. */
		plain?: boolean;
		/** A long document lists its headings first, each one a link. */
		contents?: boolean;
		children: Snippet;
	} = $props();

	let prose = $state<HTMLDivElement>();
	let headings = $state<{ id: string; text: string }[]>([]);
	// Read from the text as drawn, so the document's own words stay the only copy of them.
	$effect(() => {
		if (!contents || !prose) return;
		headings = [...prose.querySelectorAll('h2')].map((heading, i) => {
			heading.id ||= `part-${i + 1}`;
			return { id: heading.id, text: heading.textContent?.trim() ?? '' };
		});
	});
	const contentsLabel = $derived(messages(page.data.locale as Locale).controls.contents);
</script>

<svelte:element
	this={page.data.user ? 'div' : 'main'}
	id={page.data.user ? undefined : 'main'}
	class={page.data.user ? undefined : 'px-4 pb-16 md:px-8'}
>
	<!-- A reader of the app has its band; a visitor gets the title of a public page. -->
	<Page width="reading" quiet bare={!page.data.user} {crumbs} {title}>
		{#if !page.data.user}
			<header class="pt-4 pb-7 md:pt-8 md:pb-9">
				{#if crumbs}
					<Breadcrumb {crumbs} />
				{/if}
				<h1 class="font-display text-display text-balance text-ink">{title}</h1>
			</header>
		{/if}
		{@render lead?.()}
		{#if headings.length > 0}
			<nav aria-label={contentsLabel} class="mb-6">
				<p class="text-meta font-semibold text-muted">{contentsLabel}</p>
				<ul class="mt-1 grid gap-x-6 sm:grid-cols-2">
					{#each headings as heading (heading.id)}
						<li>
							<a href="#{heading.id}" class="inline-block py-1 text-body text-ink hover:underline">
								{heading.text}
							</a>
						</li>
					{/each}
				</ul>
			</nav>
		{/if}
		{#if plain}
			{@render children()}
		{:else}
			<div class={[!page.data.user && 'rounded-surface bg-panel px-5 py-6 sm:px-9 sm:py-8']}>
				<div
					bind:this={prose}
					class="docs-prose font-serif text-prose text-ink-2 [&_a]:text-ink [&_a]:line-name [&_a]:hover:bg-selected [&_h2]:mt-8 [&_h2]:mb-3 [&_h2]:font-display [&_h2]:text-head [&_h2]:text-ink [&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:text-title [&_h3]:font-semibold [&_h3]:text-ink [&_li]:mb-1 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-4 [&_strong]:font-semibold [&_strong]:text-ink [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-6"
				>
					{@render children()}
				</div>
			</div>
		{/if}
	</Page>
</svelte:element>
