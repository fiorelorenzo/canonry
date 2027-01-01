<script lang="ts">
	/** The one place a setting says how its save went (docs/ux/GRAMMAR.md): on the setting's
	 * help line where it has one, and otherwise taking no room until there is something to say. */
	import CheckIcon from '@lucide/svelte/icons/check';
	import { page } from '$app/state';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.ts';
	import type { Save } from './save.svelte.ts';

	let { save, help, class: className }: { save: Save; help?: string; class?: string } = $props();

	const t = $derived(messages(page.data.locale as Locale).controls);

	// The answer to a press is brought into view, clear of the fade above the bar.
	let line = $state<HTMLElement>();
	$effect(() => {
		if (save.status === 'saved' || save.status === 'error') {
			line?.scrollIntoView({ block: 'nearest' });
		}
	});
</script>

<p
	bind:this={line}
	class={save.status === 'idle' && !help
		? 'sr-only'
		: cn('flex min-h-6 scroll-mb-10 items-center gap-1.5 text-meta text-ink-2', className)}
	role={save.status === 'error' ? 'alert' : 'status'}
>
	{#if save.status === 'saving'}
		{t.saving}
	{:else if save.status === 'saved'}
		<CheckIcon class="size-4 text-ok" aria-hidden="true" />{t.saved}
	{:else if save.status === 'error'}
		<span class="text-danger">{save.error ?? t.saveFailed}</span>
	{:else if help}
		<span class="text-muted">{help}</span>
	{/if}
</p>
