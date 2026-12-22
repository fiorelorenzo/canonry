<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { cn } from '#lib/utils/cn.js';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: DialogPrimitive.OverlayProps = $props();
</script>

<!-- The scrim is its own token: darker than the ground in both palettes. -->
<DialogPrimitive.Overlay
	bind:ref
	data-slot="dialog-overlay"
	class={cn(
		'fixed inset-0 isolate z-50 bg-scrim duration-panel ease-arrive data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:ease-leave data-closed:fade-out-0',
		className
	)}
	{...restProps}
/>
