<script lang="ts">
	/** Draws the one toast at the foot, above whatever is fixed there: the phone's bar or the
	 * field's pill. */
	import { page } from '$app/state';
	import { shellLayoutState } from '#lib/components/shell/shell-layout-state.svelte.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import Toast from './toast.svelte';
	import { toasts } from './toasts.svelte.ts';

	/** Long enough to read and to reach Undo; held while the pointer or focus is on it. */
	const STAYS_MS = 8000;

	const t = $derived(messages(page.data.locale as Locale).controls);
	let held = $state(false);

	$effect(() => {
		const shown = toasts.current;
		if (!shown || held) return;
		const timer = setTimeout(() => {
			if (toasts.current?.id !== shown.id) return;
			toasts.current = null;
			shown.gone?.();
		}, STAYS_MS);
		return () => clearTimeout(timer);
	});
</script>

{#if toasts.current}
	{@const shown = toasts.current}
	<div
		class="pointer-events-none fixed inset-x-4 z-50 flex justify-center"
		style:bottom="{Math.max(shellLayoutState.phoneNavHeight, shellLayoutState.dockHeight) + 12}px"
		data-toaster
		onfocusin={() => (held = true)}
		onfocusout={() => (held = false)}
		onpointerenter={() => (held = true)}
		onpointerleave={() => (held = false)}
	>
		{#key shown.id}
			<Toast
				class="pointer-events-auto max-w-md"
				action={shown.undo
					? {
							label: t.undo,
							onclick: () => {
								// `shown` follows the store, so the act is read before it is cleared.
								const { undo } = shown;
								toasts.current = null;
								held = false;
								undo?.();
							}
						}
					: shown.action
						? {
								label: shown.action.label,
								onclick: () => {
									const { run } = shown.action!;
									toasts.current = null;
									held = false;
									run();
								}
							}
						: undefined}
			>
				{shown.text}
			</Toast>
		{/key}
	</div>
{/if}
