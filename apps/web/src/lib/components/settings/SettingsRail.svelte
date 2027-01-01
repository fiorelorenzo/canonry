<script lang="ts" module>
	import type { Component } from 'svelte';

	/** One section of a settings page. */
	export interface SettingsSection {
		href: string;
		label: string;
		icon: Component<{ class?: string; 'aria-hidden'?: boolean | 'true' }>;
		/** Something in it is waiting to be set up. */
		todo?: boolean;
		/** The section that deletes. */
		danger?: boolean;
		/** Set apart from the settings above it: pages about them rather than of them. */
		apart?: boolean;
	}
</script>

<script lang="ts">
	/**
	 * The one list of sections both settings pages share, the world's and the account's (RD13):
	 * a column beside the page from 1024px, a row to scroll above it below that. The section
	 * being read is brought into view in the row, without moving the page, and the row fades at
	 * its edges so a section cut there reads as more to scroll to.
	 */
	import { page } from '$app/state';
	import CircleDashedIcon from '@lucide/svelte/icons/circle-dashed';
	import { cn } from '#lib/utils/cn.js';

	let {
		sections,
		label,
		todoLabel
	}: { sections: SettingsSection[]; label: string; todoLabel?: string } = $props();

	function inView(link: HTMLAnchorElement) {
		const row = link.parentElement;
		if (row && row.scrollWidth > row.clientWidth) {
			row.scrollLeft = link.offsetLeft - (row.clientWidth - link.clientWidth) / 2;
		}
	}
</script>

<nav
	aria-label={label}
	class="relative -mx-4 flex [scrollbar-width:none] gap-1 overflow-x-auto [mask-image:linear-gradient(to_right,transparent,black_2rem,black_calc(100%-2rem),transparent)] px-4 pt-1 pb-2 lg:sticky lg:top-6 lg:mx-0 lg:w-52 lg:shrink-0 lg:flex-col lg:self-start lg:overflow-visible lg:[mask-image:none] lg:p-0"
>
	{#each sections as section, index (section.href)}
		{@const active = page.url.pathname === section.href}
		{#if section.apart && !sections[index - 1]?.apart}
			<hr class="my-1.5 hidden border-line lg:block" />
		{/if}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- both layouts that list the sections
		     build each `href` with `resolve()` -->
		<a
			href={section.href}
			class={cn(
				'flex min-h-11 shrink-0 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-body whitespace-nowrap',
				// The hover ground belongs to the other sections, so it never paints over the one read.
				active ? 'bg-selected font-semibold text-ink' : 'text-ink-2 hover:bg-panel',
				section.danger && 'text-danger'
			)}
			aria-current={active ? 'page' : undefined}
			{@attach active ? inView : undefined}
		>
			<section.icon class="size-4 shrink-0" aria-hidden="true" />
			{section.label}
			{#if section.todo}
				<CircleDashedIcon class="size-4 text-warn lg:ml-auto" aria-hidden="true" />
				<span class="sr-only">{todoLabel}</span>
			{/if}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/each}
</nav>
