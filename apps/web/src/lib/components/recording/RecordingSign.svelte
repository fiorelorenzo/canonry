<!--
	LOR-2284: the recording goes on while the GM looks something up, so leaving the desk asks
	nothing: a small sign stays on every other page, with the time and the way back. Asking at
	every step away would stop the very thing an evening needs the wiki for.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PauseIcon from '@lucide/svelte/icons/pause';
	import type { ShellLive } from '#lib/components/shell/live.ts';
	import { live } from '#lib/components/shell/live.svelte.ts';
	import { shellLayoutState } from '#lib/components/shell/shell-layout-state.svelte.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { clock, recorder } from './recording.svelte.ts';
	import { signShows } from './start.ts';

	let { locale }: { locale: Locale } = $props();

	const t = $derived(messages(locale).recording);
	const marked = $derived.by(() => {
		const read =
			live.read && live.read.universeSlug === page.params.universe
				? live.read
				: (page.data as { live?: ShellLive }).live;
		return Boolean(read?.runningSince);
	});
	const shows = $derived(
		signShows(recorder.state, recorder.world, page.route.id, page.params.universe, marked)
	);
	const paused = $derived(recorder.state === 'paused');
</script>

{#if shows}
	<!-- At the top of a wide screen; above the phone's bar, clear of the world's name. -->
	<nav
		class="fixed left-1/2 z-50 -translate-x-1/2 max-md:bottom-[calc(var(--bar)+0.5rem)] md:top-2"
		style:--bar="{shellLayoutState.phoneNavHeight}px"
		aria-label={t.label}
	>
		<a
			class="flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-edge bg-panel px-4 text-meta font-semibold whitespace-nowrap text-ink hover:bg-control focus-visible:outline-2 focus-visible:outline-focus"
			href={resolve(`w/${recorder.world!}/table`)}
			data-recording-sign
		>
			{#if paused}
				<PauseIcon class="size-4 text-warn" aria-hidden="true" />
			{:else}
				<span
					class={['size-3 rounded-full', recorder.state === 'trouble' ? 'bg-warn' : 'bg-danger']}
					aria-hidden="true"
				></span>
			{/if}
			<span class="sr-only">{paused ? t.paused : t.live}</span>
			<span class="tabular-nums">{clock(recorder.elapsedMs)}</span>
			<span>{t.backToDesk}</span>
		</a>
	</nav>
{/if}
