<script lang="ts">
	/** A long text with its contents beside it: the terms and the privacy page. */
	import type { Snippet } from 'svelte';

	let {
		heading,
		lead,
		tocLabel,
		sections,
		children
	}: {
		heading: string;
		lead: string;
		tocLabel: string;
		sections: { id: string; heading: string }[];
		children: Snippet;
	} = $props();
</script>

<main id="main" class="shell pt-4 lg:pt-10">
	<h1 class="font-display text-chapter text-balance">{heading}</h1>
	<p class="mt-4 lead">{lead}</p>
	<div class="mt-10 grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
		<nav
			aria-label={tocLabel}
			class="sticky top-4 grid max-h-[calc(100svh-2rem)] gap-0.5 overflow-y-auto rounded-surface bg-panel p-3 max-lg:hidden"
		>
			{#each sections as section (section.id)}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a place on this page -->
				<a
					href="#{section.id}"
					class="rounded-md px-3 py-2 font-medium text-ink-2 hover:bg-panel-2 hover:text-ink"
				>
					{section.heading}
				</a>
			{/each}
		</nav>
		<div class="rounded-surface bg-panel px-5 py-7 text-prose sm:px-10 sm:py-10">
			<div class="max-w-[68ch]">{@render children()}</div>
		</div>
	</div>
</main>
