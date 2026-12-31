<script lang="ts">
	/**
	 * A chip: a short name in a pill that can be followed (`href`), pressed (`onclick`)
	 * or only read. `selected` is ink; `proposed` is the dashed amber of something the
	 * Loremaster suggests and nobody has accepted (RD3). A status is a `ui/badge`, not
	 * a chip.
	 */
	import { cn } from '#lib/utils/cn.js';
	import type { Snippet } from 'svelte';
	import type { HTMLAnchorAttributes, HTMLAttributes, HTMLButtonAttributes } from 'svelte/elements';

	let {
		href,
		selected = false,
		proposed = false,
		leading,
		class: className,
		children,
		onclick,
		...restProps
	}: Omit<HTMLAnchorAttributes, 'onclick'> & {
		onclick?: HTMLButtonAttributes['onclick'];
		selected?: boolean;
		proposed?: boolean;
		/** A kind symbol, at its small size, before the name. */
		leading?: Snippet;
	} = $props();

	const classes = $derived(
		cn(
			'inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-transparent bg-control px-3 py-1 text-meta font-semibold text-ink tabular-nums transition-all',
			(href || onclick) &&
				'cursor-pointer hover:bg-frame-2 active:scale-[0.96] pointer-coarse:min-h-11',
			leading && 'pl-1',
			selected && 'bg-primary text-primary-foreground hover:bg-primary-hover',
			proposed && 'border-dashed border-lore-line text-lore',
			className
		)
	);
</script>

{#snippet content()}
	{@render leading?.()}
	{@render children?.()}
{/snippet}

<!-- eslint-disable svelte/no-navigation-without-resolve -- generic like the button:
     `href` is whatever a caller passed, and every call site resolves its own path. -->
{#if href}
	<a data-slot="chip" {href} class={classes} {...restProps}>{@render content()}</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{:else if onclick}
	<button
		data-slot="chip"
		type="button"
		class={classes}
		{onclick}
		{...restProps as HTMLButtonAttributes}
	>
		{@render content()}
	</button>
{:else}
	<span data-slot="chip" class={classes} {...restProps as HTMLAttributes<HTMLSpanElement>}>
		{@render content()}
	</span>
{/if}
