<script lang="ts">
	/**
	 * What something costs in credits (LOR-2268): the sign and a number, never the word. The
	 * popover says what is paid and when; a screen reader hears the amount in words. Put it inside
	 * the control that spends and the control carries both. When the balance cannot pay an exact
	 * price it says so before the press, and the press leads to the plans instead.
	 */
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { messages, numberFormat, type Locale } from '#lib/i18n/index.ts';
	import type { ShellQuota } from '#lib/components/shell/types.ts';
	import CreditIcon from './CreditIcon.svelte';
	import Tip from './Tip.svelte';
	import { tipped } from './tip.ts';

	let {
		credits,
		what,
		upTo = false,
		gate = !upTo,
		needs = credits,
		class: className = ''
	}: {
		credits: number;
		/** What is paid, and when. */
		what: string;
		upTo?: boolean;
		/** Off where the balance is not what pays, or where less than all of it still runs. */
		gate?: boolean;
		/** The least the balance must hold for the press to do something: one of several drafts,
		 * where the server keeps what it managed. */
		needs?: number;
		class?: string;
	} = $props();

	const data = $derived(page.data as { locale: Locale; shellQuota?: ShellQuota | null });
	const t = $derived(messages(data.locale).credits);
	const number = $derived(
		numberFormat(data.locale, { maximumFractionDigits: 2, useGrouping: 'always' }).format(credits)
	);
	// A price of 0 is the GM's own key: a balance below zero stops nothing there.
	const short = $derived(
		gate && credits > 0 && !!data.shellQuota && needs > data.shellQuota.remaining
	);

	const uid = $props.id();
	let tip: HTMLElement | undefined = $state();
</script>

<span
	class={[
		'inline-flex items-center gap-1 font-semibold whitespace-nowrap tabular-nums',
		short ? 'rounded-md bg-warn-bg px-1.5 text-warn' : className
	]}
	data-cost
	data-short={short || undefined}
	{@attach tip &&
		tipped({
			tip,
			stop: short
				? {
						why: t.short,
						action: t.seePlans,
						go: () => void goto(resolve('settings/billing'))
					}
				: undefined
		})}
>
	{#if upTo}<span class="font-normal" aria-hidden="true">{t.upToShort}</span>{/if}
	<CreditIcon />
	<span aria-hidden="true">{number}</span>
	<span class="sr-only">
		{upTo ? t.upTo(credits) : t.amount(credits)}{short ? `. ${t.notEnough}` : ''}
	</span>
</span>
<Tip id="{uid}-tip" bind:ref={tip}>
	<span class="mb-0.5 flex items-center gap-1 text-body font-semibold tabular-nums">
		{#if upTo}<span class="font-normal">{t.upToShort}</span>{/if}
		<CreditIcon />{number}
	</span>
	{short ? t.notEnough : what}
</Tip>
