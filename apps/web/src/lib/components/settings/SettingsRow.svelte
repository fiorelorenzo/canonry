<script lang="ts">
	/**
	 * One setting (docs/ux/GRAMMAR.md): its name beside what it holds, stacked where the
	 * column is too narrow for both, and how its save went under the control,
	 * where there is something to say.
	 */
	import type { Snippet } from 'svelte';
	import { SaveState, type Save } from '#lib/components/ui/save-state/index.ts';

	let {
		label,
		hint,
		save,
		id,
		children
	}: {
		label: string;
		hint?: string;
		save?: Save;
		id?: string;
		children: Snippet;
	} = $props();
</script>

<section {id} class="@container rounded-surface bg-panel p-5 md:p-6">
	<div class="grid gap-x-6 gap-y-3 @xl:grid-cols-[12rem_minmax(0,1fr)]">
		<div>
			<h3 class="font-display text-title text-ink">{label}</h3>
			{#if hint}
				<p class="mt-1 text-meta text-muted">{hint}</p>
			{/if}
		</div>
		<div class="grid min-w-0 content-start gap-2">
			{@render children()}
			{#if save}
				<SaveState {save} />
			{/if}
		</div>
	</div>
</section>
