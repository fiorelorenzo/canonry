<script lang="ts">
	/**
	 * The sign of an import (LOR-2259): a running one with the pages read of the total, and once
	 * it ends, what waits for the GM. Pressing it opens the import's page. The rail and the
	 * phone's top bar show the same one.
	 */
	import CheckIcon from '@lucide/svelte/icons/check';
	import FileInputIcon from '@lucide/svelte/icons/file-input';
	import PauseIcon from '@lucide/svelte/icons/pause';
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.ts';
	import type { ImportSign } from './sign.ts';

	let {
		sign,
		universeSlug,
		locale,
		variant
	}: {
		sign: ImportSign;
		universeSlug: string;
		locale: Locale;
		/** `rail` is the open rail's row, `icon` the closed rail's, `bar` the phone's. */
		variant: 'rail' | 'icon' | 'bar';
	} = $props();

	const t = $derived(messages(locale).import.sign);

	const label = $derived(
		sign.state === 'running'
			? t.running(sign.read, sign.total)
			: sign.state === 'queued'
				? t.waiting
				: sign.state === 'finished'
					? t.finished(sign.pending)
					: t.stopped
	);
	// Where there is no room for the sentence: what it is, and the figure.
	const short = $derived(
		sign.state === 'running'
			? `${sign.read}/${sign.total}`
			: sign.state === 'finished'
				? t.short(sign.pending)
				: ''
	);
	const percent = $derived(
		sign.state === 'running' && sign.total > 0 ? Math.round((sign.read / sign.total) * 100) : 0
	);
	const Icon = $derived(
		sign.state === 'finished' ? CheckIcon : sign.state === 'stopped' ? PauseIcon : FileInputIcon
	);
</script>

<a
	href={resolve(`w/${universeSlug}/import/${sign.jobId}`)}
	aria-label={`${label}. ${t.open}`}
	title={variant === 'rail' ? undefined : label}
	data-testid="import-sign"
	class={cn(
		'relative flex min-h-11 items-center overflow-hidden rounded-md bg-panel text-meta font-semibold text-ink tabular-nums hover:bg-panel-2',
		variant === 'rail' && 'w-full gap-2.5 px-3 py-1.5',
		variant === 'icon' && 'w-full flex-col justify-center gap-0.5 py-1',
		variant === 'bar' && 'shrink-0 gap-1.5 rounded-full px-3'
	)}
>
	<Icon class="size-4.5 flex-none" aria-hidden="true" />
	{#if variant === 'rail'}
		<span class="min-w-0 flex-1">{label}</span>
	{:else if short}
		<span aria-hidden="true">{short}</span>
	{/if}
	{#if sign.state === 'running'}
		<span class="absolute inset-x-0 bottom-0 h-1 bg-frame-2" aria-hidden="true">
			<span class="block h-full bg-primary transition-[width]" style:width="{percent}%"></span>
		</span>
	{/if}
</a>
