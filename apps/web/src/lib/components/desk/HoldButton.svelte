<!--
	The second, deliberate press for what cannot be taken back quietly (LOR-2283): held for a
	moment with a finger or a pointer, never set off by the Enter that opened the question.
	Keyboards confirm with Ctrl or Cmd and Enter, which the card listens for.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { buttonVariants } from '#lib/components/ui/button/index.ts';
	import { cn } from '#lib/utils/cn.ts';

	let {
		onheld,
		label,
		disabled = false,
		keyed = false,
		class: className,
		children
	}: {
		onheld: () => void;
		/** The whole of what holding does, where the words on it are shorter. */
		label?: string;
		disabled?: boolean;
		/** Takes Ctrl or Cmd and Enter itself, where no card around it listens for them. */
		keyed?: boolean;
		class?: string;
		children: Snippet;
	} = $props();

	const HOLD_MS = 640;
	let holding = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	function start(event: PointerEvent) {
		if (disabled || event.button !== 0) return;
		holding = true;
		timer = setTimeout(() => {
			holding = false;
			onheld();
		}, HOLD_MS);
	}

	function stop() {
		holding = false;
		clearTimeout(timer);
	}

	function onkeydown(event: KeyboardEvent) {
		if (!keyed || disabled || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
		event.preventDefault();
		onheld();
	}

	$effect(() => () => clearTimeout(timer));
</script>

<button
	type="button"
	{disabled}
	aria-label={label}
	title={label}
	class={cn(buttonVariants(), 'relative touch-none overflow-hidden select-none', className)}
	{onkeydown}
	onpointerdown={start}
	onpointerup={stop}
	onpointerleave={stop}
	onpointercancel={stop}
	oncontextmenu={(event) => event.preventDefault()}
>
	<!-- The fill says how much of the hold is left; without motion it only darkens. -->
	<span
		aria-hidden="true"
		class={[
			'absolute inset-0 origin-left bg-primary-foreground/25 motion-reduce:scale-x-100',
			holding
				? 'scale-x-100 opacity-100 transition-transform duration-trace ease-linear'
				: 'scale-x-0 opacity-0'
		]}
	></span>
	<span class="relative inline-flex items-center gap-2">{@render children()}</span>
</button>
