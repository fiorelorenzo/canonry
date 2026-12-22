<script lang="ts">
	/** A status, told by an icon and words, never by colour alone. */
	import Icon, { type IconName } from './Icon.svelte';

	let {
		tone = 'plain',
		icon,
		label
	}: { tone?: 'ok' | 'warn' | 'info' | 'plain'; icon?: IconName; label: string } = $props();

	const TONE = {
		ok: 'bg-ok-bg text-ok',
		warn: 'bg-warn-bg text-warn',
		info: 'bg-info-bg text-info',
		plain: 'bg-panel-2 text-ink-2'
	};
</script>

<span
	class="inline-flex items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-2 text-meta font-semibold whitespace-nowrap {TONE[
		tone
	]}"
>
	{#if icon}<Icon name={icon} size={14} />{/if}
	{label}
</span>
