<script lang="ts">
	/**
	 * What is left, in the one place it is shown (LOR-2268): by the account, as the sign and a
	 * number. A press opens plan and credits; the popover tells the included credits, which renew,
	 * from the bought ones, which never expire. A finger's tap opens that instead of leaving.
	 */
	import { goto } from '$app/navigation';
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
	const day = (date: Date | string) =>
		dateFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date));
	// The two kinds apart, and of the included ones only what is true of their renewal.
	const included = $derived.by(() => {
		const value = Math.floor(quota.includedRemaining);
		const { renewal } = quota;
		switch (renewal?.kind) {
			case 'renews':
				return t.included(value, day(renewal.date));
			case 'ends':
				return t.includedEnds(value, day(renewal.date));
			case 'unpaid':
				return t.includedUnpaid(value);
			case 'ended':
				return t.includedEnded(value);
			default:
				return t.includedOnly(value);
		}
	});
	const parts = $derived(
		[included, quota.bought > 0 ? t.bought(Math.floor(quota.bought)) : ''].filter(Boolean)
	);
	const explained = $derived(
		[
			t.left(remaining),
			...parts,
			...(spent.some((budget) => budget.id === 'warm') ? [t.prepSpent] : [])
		].join(' · ')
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
	{@attach tip &&
		tipped({
			tip,
			touch: {
				why: explained,
				action: messages(locale).shell.accountMenu.planAndCredits,
				go: () => void goto(resolve('settings/billing'))
			}
		})}
>
	<CreditIcon />
	<span aria-hidden="true">
		{number}<span class="rail-closed:hidden">{` ${t.unit(remaining)}`}</span>
	</span>
	<span class="sr-only">{t.left(remaining)}</span>
</a>
<Tip id="{uid}-tip" bind:ref={tip}>
	{explained}
</Tip>
