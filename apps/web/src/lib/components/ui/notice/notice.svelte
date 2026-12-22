<script lang="ts" module>
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleXIcon from '@lucide/svelte/icons/circle-x';
	import InfoIcon from '@lucide/svelte/icons/info';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';

	const TONES = {
		info: { fill: 'bg-info-bg', ink: 'text-info', icon: InfoIcon },
		ok: { fill: 'bg-ok-bg', ink: 'text-ok', icon: CircleCheckIcon },
		warn: { fill: 'bg-warn-bg', ink: 'text-warn', icon: TriangleAlertIcon },
		danger: { fill: 'bg-danger-bg', ink: 'text-danger', icon: CircleXIcon }
	};
</script>

<script lang="ts">
	/**
	 * A message about the page: a tint, an icon of the same tone and the words in ink.
	 * The tone is never told by the tint alone. The caller says when a screen reader
	 * has to be told at once (`role="alert"` or `role="status"`).
	 */
	import { cn } from '#lib/utils/cn.js';
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		tone = 'info',
		class: className,
		children,
		...restProps
	}: HTMLAttributes<HTMLDivElement> & {
		tone?: keyof typeof TONES;
		children: Snippet;
	} = $props();

	const look = $derived(TONES[tone]);
</script>

<div
	data-slot="notice"
	data-tone={tone}
	class={cn('flex items-start gap-3 rounded-lg px-4 py-3 text-body text-ink', look.fill, className)}
	{...restProps}
>
	<look.icon aria-hidden="true" class={cn('mt-0.5 size-4.5 shrink-0', look.ink)} />
	<div class="min-w-0">{@render children()}</div>
</div>
