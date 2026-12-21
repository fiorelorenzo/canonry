<script lang="ts">
	/** The name of a control of the closed rail, on hover and on focus. `control` spreads the
	 * props onto its own button or link. */
	import type { Snippet } from 'svelte';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';

	let {
		label,
		disabled = false,
		control
	}: {
		label: string;
		disabled?: boolean;
		control: Snippet<[Record<string, unknown>]>;
	} = $props();
</script>

<Tooltip.Root {disabled}>
	<Tooltip.Trigger>
		{#snippet child({ props })}
			{@render control(props)}
		{/snippet}
	</Tooltip.Trigger>
	<!-- Into the rail, so the name it shows sits inside a landmark. -->
	<Tooltip.Content side="right" portalProps={{ to: '#app-rail' }}>{label}</Tooltip.Content>
</Tooltip.Root>
