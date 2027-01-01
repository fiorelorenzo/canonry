<script lang="ts">
	/**
	 * What is left, in the one place it is shown (LOR-2268): by the account, as the sign and a
	 * number. A press opens plan and credits; the popover says when it renews.
	 */
	import { resolve } from '$app/paths';
	import { dateFormat, messages, numberFormat, type Locale } from '#lib/i18n/index.ts';
	import { nearlySpent } from '#lib/components/shell/quota.ts';
	import type { ShellQuota } from '#lib/components/shell/types.ts';
	import CreditIcon from './CreditIcon.svelte';
	import Tip from './Tip.svelte';
	import { tipped } from './tip.ts';

	let {
		quota,
		locale,
		class: className = ''
	}: { quota: ShellQuota; locale: Locale; class?: string } = $props();

	const t = $derived(messages(locale).credits);
	const remaining = $derived(Math.floor(quota.remaining));
	const number = $derived(numberFormat(locale, { useGrouping: 'always' }).format(remaining));
	const spent = $derived(nearlySpent(quota));
	const renews = $derived(
		quota.periodEnd
			? t.renews(dateFormat(locale, { dateStyle: 'long' }).format(new Date(quota.periodEnd)))
			: ''
	);

	const uid = $props.id();
	let tip: HTMLElement | undefined = $state();
</script>

<a
	href={resolve('settings/billing')}
	class={[
		'inline-flex min-h-9 flex-none items-center justify-center gap-1 rounded-md px-2 text-body font-semibold tabular-nums pointer-coarse:min-h-11',
		spent.length ? 'bg-warn-bg text-warn' : 'text-ink hover:bg-frame',
		className
	]}
	{@attach tip && tipped({ tip })}
>
	<CreditIcon />
	<span aria-hidden="true">{number}</span>
	<span class="sr-only">{t.left(remaining)}</span>
</a>
<Tip id="{uid}-tip" bind:ref={tip}>
	{t.left(remaining)}.
	{#if spent.some((budget) => budget.id === 'warm')}{t.prepSpent}{/if}
	{renews}
</Tip>
