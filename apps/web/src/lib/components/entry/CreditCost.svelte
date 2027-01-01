<script lang="ts">
	/**
	 * What a press costs, as an icon and a number and never in words. The control that holds it
	 * says the whole sentence as its accessible name. The one place the entry page draws a cost,
	 * until LOR-2268's shared mark takes its place.
	 */
	import CoinsIcon from '@lucide/svelte/icons/coins';

	let { credits }: { credits: number } = $props();
</script>

<span class="inline-flex items-center gap-1 tabular-nums" aria-hidden="true" data-credit-cost>
	<CoinsIcon class="size-4" />{credits}
</span>
