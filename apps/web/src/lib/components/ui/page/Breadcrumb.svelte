<script lang="ts" module>
	export interface Crumb {
		label: string;
		/** Already resolved. */
		href: string;
	}
</script>

<script lang="ts">
	/** The line above a page's title: where the page sits, each step a way back. */
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { page } from '$app/state';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { crumbs }: { crumbs: Crumb[] } = $props();

	const label = $derived(messages(page.data.locale as Locale).controls.breadcrumb);
</script>

<nav aria-label={label} class="min-w-0">
	<!-- One line: where it is too long, the steps in the middle give way first. -->
	<ol class="flex items-center gap-1 text-meta whitespace-nowrap text-muted">
		{#each crumbs as crumb, i (crumb.href)}
			<li
				class={[
					'flex min-w-0 items-center gap-1',
					i > 0 && i < crumbs.length - 1 && 'shrink-[100]',
					i > 0 && i === crumbs.length - 1 && 'max-w-1/2 shrink-0'
				]}
			>
				{#if i > 0}
					<ChevronRightIcon class="size-3.5 shrink-0" aria-hidden="true" />
				{/if}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- callers resolve -->
				<a href={crumb.href} class="truncate leading-6 hover:text-ink hover:underline">
					{crumb.label}
				</a>
			</li>
		{/each}
	</ol>
</nav>
