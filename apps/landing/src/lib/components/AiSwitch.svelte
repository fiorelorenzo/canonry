<script lang="ts">
	/** The kill switch of guardrail 4, as a toy: what stops and who goes to sleep. */
	import type { HomeCopy } from '#lib/copy/home.ts';
	import LoreFace from './LoreFace.svelte';

	let { t }: { t: HomeCopy['ai'] } = $props();

	/** Waking him gets a wave, for as long as it takes to see it. */
	const GREETING_MS = 4000;

	let on = $state(true);
	let greeting = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	function toggled() {
		clearTimeout(timer);
		greeting = on;
		if (on) timer = setTimeout(() => (greeting = false), GREETING_MS);
	}

	$effect(() => () => clearTimeout(timer));
</script>

<div class="grid gap-3.5 border-b border-line py-6 lg:grid-cols-[18rem_1fr_20rem] lg:gap-10">
	<h2 class="self-center font-display text-head">{t.heading}</h2>
	<div class="grid content-center gap-2">
		<p>{t.text}</p>
		<p class="text-muted" aria-live="polite">{on ? t.onNote : t.offNote}</p>
	</div>
	<div class="flex items-center gap-3 self-center">
		<LoreFace state={!on ? 'asleep' : greeting ? 'greeting' : 'idle'} size={80} />
		<!-- The switch is always called the same; what it is set to is said beside it. -->
		<div>
			<label class="flex cursor-pointer items-center gap-2.5">
				<input type="checkbox" role="switch" bind:checked={on} onchange={toggled} />
				<b>{t.switchLabel}</b>
			</label>
			<p class="text-meta text-ink-2">{on ? t.onState : t.offState}</p>
		</div>
	</div>
</div>

<style>
	/* A switch over the tokens' own checkbox: a track and a knob that slides. */
	input[type='checkbox'] {
		position: relative;
		width: 2.75rem;
		height: 1.625rem;
		border-radius: 9999px;
		background: var(--color-panel-2);
		transition:
			background-color var(--transition-duration-change),
			border-color var(--transition-duration-change);
	}

	input[type='checkbox']:checked {
		background: var(--color-primary);
	}

	input[type='checkbox']::after,
	input[type='checkbox']:checked::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 3px;
		width: 1rem;
		height: 1rem;
		border: 0;
		border-radius: 9999px;
		background: var(--color-ink-2);
		rotate: none;
		translate: 0 -50%;
		transition: translate var(--transition-duration-change) var(--ease-arrive);
	}

	input[type='checkbox']:checked::after {
		translate: 1.125rem -50%;
		background: var(--color-primary-foreground);
	}

	@media (prefers-reduced-motion: reduce) {
		input[type='checkbox']::after,
		input[type='checkbox']:checked::after {
			transition: none;
		}
	}
</style>
