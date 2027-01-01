<script lang="ts">
	/** Before and after, one over the other, with a handle between them (LOR-2265). */
	let {
		before,
		after,
		alt,
		labels
	}: {
		before: string;
		after: string;
		alt: string;
		labels: { before: string; after: string; slider: string };
	} = $props();

	let split = $state(50);
	const tag = 'absolute top-3 rounded-md bg-panel px-3 py-1 text-meta font-semibold text-ink';
</script>

<div class="absolute inset-0" style="--split:{split}%">
	<img src={before} alt="{alt}, {labels.before}" class="absolute inset-0 size-full object-cover" />
	<img
		src={after}
		alt="{alt}, {labels.after}"
		class="absolute inset-0 size-full object-cover [clip-path:inset(0_0_0_var(--split))]"
	/>
	<span class="{tag} left-3" aria-hidden="true">{labels.before}</span>
	<span class="{tag} right-18" aria-hidden="true">{labels.after}</span>
	<!-- A range over the whole picture: a drag, a tap and the arrows all move the line. -->
	<input
		type="range"
		min="0"
		max="100"
		step="1"
		bind:value={split}
		aria-label={labels.slider}
		class="peer absolute inset-0 z-10 m-0 size-full cursor-ew-resize touch-pan-y opacity-0"
	/>
	<span
		class="pointer-events-none absolute inset-y-0 left-(--split) w-1 -translate-x-1/2 bg-primary-foreground outline-1 outline-primary"
		aria-hidden="true"
	></span>
	<span
		class="pointer-events-none absolute top-1/2 left-(--split) grid size-11 -translate-1/2 place-items-center rounded-full border-2 border-primary bg-primary-foreground text-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus"
		aria-hidden="true"
	>
		↔
	</span>
</div>
