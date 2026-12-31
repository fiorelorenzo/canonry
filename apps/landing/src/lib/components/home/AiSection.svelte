<script lang="ts">
	/** The kill switch of guardrail 4: what stays, and who goes to sleep. */
	import { arrive } from '#lib/arrive.ts';
	import type { HomeCopy } from '#lib/copy/home.ts';
	import Sage from './Sage.svelte';

	let { t }: { t: HomeCopy['ai'] } = $props();

	let on = $state(true);
</script>

<section class="shell pt-24 lg:pt-40">
	<div
		class="grid items-end gap-x-8 overflow-hidden rounded-surface bg-panel px-6 pt-8 sm:grid-cols-[1fr_auto] sm:px-12 sm:pt-12 lg:px-16 lg:pt-16"
		{@attach arrive}
	>
		<div class="sm:pb-12 lg:pb-16">
			<h2 class="font-display text-chapter text-balance">{t.heading}</h2>
			<p class="mt-5 lead">{t.lead}</p>
			<input
				class="needs-script"
				type="checkbox"
				role="switch"
				bind:checked={on}
				aria-label={t.switchLabel}
			/>
		</div>
		<Sage state={on ? 'idle' : 'asleep'} class="mx-auto w-52 sm:w-60 lg:w-80" />
	</div>
</section>

<style>
	/* A large switch over the tokens' own checkbox: a track and a knob that slides. */
	input[type='checkbox'] {
		position: relative;
		width: 6.5rem;
		height: 3.75rem;
		margin-top: 1.5rem;
		/* Off, the edge and the knob are what is seen of it (WCAG 1.4.11). */
		border: 2px solid var(--color-ink-2);
		border-radius: 9999px;
		background: var(--color-panel);
		transition:
			background-color var(--transition-duration-change),
			border-color var(--transition-duration-change);
	}

	input[type='checkbox']:checked {
		border-color: var(--color-primary);
		background: var(--color-primary);
	}

	input[type='checkbox']::after,
	input[type='checkbox']:checked::after {
		content: '';
		position: absolute;
		top: 0.25rem;
		left: 0.25rem;
		width: 3rem;
		height: 3rem;
		border: 0;
		border-radius: 9999px;
		background: var(--color-ink-2);
		rotate: none;
		translate: none;
		transition: translate var(--transition-duration-change) var(--ease-spring);
	}

	input[type='checkbox']:checked::after {
		translate: 2.75rem 0;
		background: var(--color-primary-foreground);
	}

	@media (prefers-reduced-motion: reduce) {
		input[type='checkbox']::after,
		input[type='checkbox']:checked::after {
			transition: none;
		}
	}
</style>
