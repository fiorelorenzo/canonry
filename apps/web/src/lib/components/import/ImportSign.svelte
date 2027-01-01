<script lang="ts">
	/**
	 * The sign of an import under way (LOR-2259): the pages read of the total. Pressing it opens
	 * the import's page. It goes when the import ends, which the shell says once (`ended.ts`).
	 */
	import FileInputIcon from '@lucide/svelte/icons/file-input';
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
		/** `rail` is the open rail's row, `icon` the closed rail's, `line` the phone's. */
		variant: 'rail' | 'icon' | 'line';
	} = $props();

	const t = $derived(messages(locale).import.sign);

	const label = $derived(sign.state === 'running' ? t.running(sign.read, sign.total) : t.waiting);
	const short = $derived(sign.state === 'running' ? `${sign.read}/${sign.total}` : '');
	const percent = $derived(
		sign.state === 'running' && sign.total > 0 ? Math.round((sign.read / sign.total) * 100) : 0
	);
</script>

<a
	href={resolve(`w/${universeSlug}/import/${sign.jobId}`)}
	aria-label={`${label}. ${t.open}`}
	title={variant === 'icon' ? label : undefined}
	data-testid="import-sign"
	class={cn(
		'relative flex items-center overflow-hidden rounded-md bg-panel text-meta font-semibold text-ink tabular-nums hover:bg-panel-2',
		variant === 'rail' && 'min-h-11 w-full gap-2.5 px-3 py-1.5',
		variant === 'icon' && 'min-h-11 w-full flex-col justify-center gap-0.5 py-1',
		variant === 'line' && 'min-h-7 w-full gap-2 px-3 pb-1'
	)}
>
	{#if variant !== 'line'}
		<FileInputIcon class="size-4.5 flex-none" aria-hidden="true" />
	{/if}
	{#if variant === 'icon'}
		<span aria-hidden="true">{short}</span>
	{:else}
		<span class="min-w-0 flex-1 truncate">{label}</span>
	{/if}
	<span class="absolute inset-x-0 bottom-0 h-0.5 bg-frame-2" aria-hidden="true">
		<span class="block h-full bg-primary transition-[width]" style:width="{percent}%"></span>
	</span>
</a>
