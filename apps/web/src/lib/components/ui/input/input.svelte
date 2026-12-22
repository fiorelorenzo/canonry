<script lang="ts">
	import { cn, type WithElementRef } from '#lib/utils/cn.js';
	import type { HTMLInputAttributes, HTMLInputTypeAttribute } from 'svelte/elements';

	type InputType = Exclude<HTMLInputTypeAttribute, 'file'>;

	type Props = WithElementRef<
		Omit<HTMLInputAttributes, 'type'> &
			({ type: 'file'; files?: FileList } | { type?: InputType; files?: undefined })
	>;

	let {
		ref = $bindable(null),
		value = $bindable(),
		type,
		files = $bindable(),
		class: className,
		'data-slot': dataSlot = 'input',
		...restProps
	}: Props = $props();
</script>

{#if type === 'file'}
	<input
		bind:this={ref}
		data-slot={dataSlot}
		class={cn(
			'h-11 w-full min-w-0 rounded-md border-[1.5px] border-line-2 bg-panel px-3 py-1 text-body transition-colors file:inline-flex file:h-8 file:border-0 file:bg-transparent file:text-body file:font-semibold file:text-ink placeholder:text-muted hover:border-ink-2 focus-visible:border-focus focus-visible:outline-offset-0 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-danger',
			className
		)}
		type="file"
		bind:files
		bind:value
		{...restProps}
	/>
{:else}
	<input
		bind:this={ref}
		data-slot={dataSlot}
		class={cn(
			'h-11 w-full min-w-0 rounded-md border-[1.5px] border-line-2 bg-panel px-3 py-1 text-body transition-colors file:inline-flex file:h-8 file:border-0 file:bg-transparent file:text-body file:font-semibold file:text-ink placeholder:text-muted hover:border-ink-2 focus-visible:border-focus focus-visible:outline-offset-0 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-danger',
			className
		)}
		{type}
		bind:value
		{...restProps}
	/>
{/if}
