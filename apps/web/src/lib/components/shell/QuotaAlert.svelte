<script lang="ts">
	/** The warning the shell shows only when a budget is nearly spent (decision RD7); the
	 * meters themselves are on the plan page it links to. `compact` says the rail is closed, which
	 * names the icon in a tooltip; its look is `rail-closed:`. */
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import RailTip from './RailTip.svelte';
	import { nearlySpent } from './quota.ts';
	import type { ShellQuota } from './types.ts';

	let {
		quota,
		locale,
		compact = false
	}: { quota: ShellQuota; locale: Locale; compact?: boolean } = $props();

	const t = $derived(messages(locale).shell.quota);
	const lines = $derived(
		nearlySpent(quota).map((budget) => {
			const heading = budget.id === 'included' ? t.includedHeading : t.warmHeading;
			// What is left is shown rounded, so under half a credit reads as none.
			return Math.round(budget.remaining) === 0
				? t.spent(heading)
				: t.nearlySpent(heading, t.ratio(budget.remaining, budget.total));
		})
	);
</script>

{#if lines.length > 0}
	<RailTip label={lines.join(' ')} disabled={!compact}>
		{#snippet control(props)}
			<a
				{...props}
				href={resolve('settings/billing')}
				class="block rounded-md bg-warn-bg px-2.5 py-1.5 text-meta text-warn rail-closed:flex rail-closed:justify-center rail-closed:px-0 rail-closed:py-2"
			>
				<TriangleAlertIcon class="hidden size-4.5 rail-closed:block" aria-hidden="true" />
				{#each lines as line (line)}
					<span class="block rail-closed:sr-only">{line}</span>
				{/each}
			</a>
		{/snippet}
	</RailTip>
{/if}
