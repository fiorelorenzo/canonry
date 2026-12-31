<script lang="ts">
	/** A list of places to read, one ruled row each. */
	import type { Component } from 'svelte';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';

	let {
		links
	}: { links: readonly { href: string; title: string; text: string; icon?: Component }[] } =
		$props();
</script>

<ul class="divide-y divide-line rounded-surface bg-panel px-5">
	{#each links as link (link.href)}
		<li>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- every caller passes a resolved path -->
			<a href={link.href} class="group flex items-center gap-4 py-4 hover:bg-panel-2">
				{#if link.icon}
					<link.icon class="size-5 shrink-0 text-ink" aria-hidden="true" />
				{/if}
				<span class="min-w-0 flex-1">
					<span class="block text-title font-semibold text-ink">{link.title}</span>
					<span class="block text-body text-ink-2">{link.text}</span>
				</span>
				<ChevronRightIcon class="size-4.5 shrink-0 text-ink-2" aria-hidden="true" />
			</a>
		</li>
	{/each}
</ul>
