<!--
	LOR-2284: how loud what arrives is. The bars stand still unless sound reaches the recorder,
	which is what they are for: proof that it hears.
-->
<script lang="ts">
	let { level, class: className = '' }: { level: number; class?: string } = $props();

	const SHAPE = [0.45, 0.75, 1, 0.65, 0.9, 0.55];
	/** -55 dBFS is silence and -10 is full, which is a voice around a table. */
	const loud = $derived(
		level > 0 ? Math.min(1, Math.max(0, (20 * Math.log10(level) + 55) / 45)) : 0
	);
</script>

<span
	class={['inline-flex h-5 items-center gap-[3px]', className]}
	aria-hidden="true"
	data-level={loud.toFixed(2)}
>
	{#each SHAPE as share, at (at)}
		<span
			class="h-full w-1 rounded-full bg-current transition-transform duration-press ease-linear motion-reduce:transition-none"
			style:transform="scaleY({0.14 + 0.86 * loud * share})"
		></span>
	{/each}
</span>
