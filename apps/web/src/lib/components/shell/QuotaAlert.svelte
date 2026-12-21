<script lang="ts">
	/** The warning the shell shows only when a budget is nearly spent (decision RD7); the
	 * meters themselves are on the plan page it links to. `compact` is the closed rail. */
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
		nearlySpent(quota).map((budget) =>
			t.nearlySpent(
				budget.id === 'included' ? t.includedHeading : t.warmHeading,
				t.ratio(budget.remaining, budget.total)
			)
		)
	);
</script>

{#if lines.length > 0}
	<RailTip label={lines.join(' ')} disabled={!compact}>
		{#snippet control(props)}
			<a
				{...props}
				href={resolve('settings/billing')}
				class="block rounded-md bg-warn-bg text-meta text-warn {compact
					? 'flex justify-center py-2'
					: 'px-2.5 py-1.5'}"
			>
				{#if compact}
					<TriangleAlertIcon class="size-4.5" aria-hidden="true" />
				{/if}
				{#each lines as line (line)}
					<span class={compact ? 'sr-only' : 'block'}>{line}</span>
				{/each}
			</a>
		{/snippet}
	</RailTip>
{/if}
