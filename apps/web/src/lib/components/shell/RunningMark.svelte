<!--
	LOR-2287: on "Sessioni" while a session is played: a breathing dot and how long it has run.
	While this device records it (LOR-2284) the dot says the recording's state instead, so the
	session is shown in one place. A recording in trouble is a warning, named on hover and
	announced to a screen reader.
-->
<script lang="ts">
	import PauseIcon from '@lucide/svelte/icons/pause';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { recorder } from '#lib/components/recording/recording.svelte.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import Elapsed from './Elapsed.svelte';

	let {
		since,
		slug,
		locale,
		class: className
	}: { since: string; slug: string; locale: Locale; class?: string } = $props();

	const t = $derived(messages(locale));
	const recording = $derived(
		recorder.world === slug &&
			(recorder.state === 'on' || recorder.state === 'paused' || recorder.state === 'trouble')
			? recorder.state
			: null
	);
	const trouble = $derived.by(() => {
		if (recording !== 'trouble' || !recorder.trouble) return '';
		return recorder.trouble === 'silent' ? t.recording.nothingHeard : t.recording[recorder.trouble];
	});
	const said = $derived(
		recording === 'paused'
			? t.recording.paused
			: recording
				? t.recording.live
				: t.shell.sidebar.running
	);
</script>

<span
	class={['flex items-center gap-1.5 text-meta font-semibold', className]}
	title={trouble || undefined}
	data-running
>
	{#if trouble}
		<TriangleAlertIcon class="size-4 text-warn" aria-hidden="true" />
	{:else if recording === 'paused'}
		<PauseIcon class="size-3.5 text-warn" aria-hidden="true" />
	{:else}
		<span class="motion-breathe size-2.5 rounded-full bg-danger" aria-hidden="true"></span>
	{/if}
	<!-- Always there, so that what appears in it is announced. -->
	<span class="sr-only" role="status">{trouble}</span>
	{#if !trouble}<span class="sr-only">{said},</span>{/if}
	<Elapsed {since} class="rail-closed:sr-only" />
</span>
