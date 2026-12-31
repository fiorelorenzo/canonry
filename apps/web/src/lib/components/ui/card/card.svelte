<script lang="ts" module>
	import { type VariantProps } from 'tailwind-variants';
	import { tv } from '#lib/utils/cn.ts';

	/* LV1: a surface on the ground, told apart by its fill. `lore` is the Loremaster's
	 * solid amber and is for what waits on the GM because of him (RD3); `sunk` is a block
	 * inside another surface. */
	export const cardVariants = tv({
		base: 'min-w-0',
		variants: {
			tone: {
				default: 'rounded-surface bg-panel text-ink',
				sunk: 'rounded-lg bg-panel-2 text-ink',
				lore: 'rounded-surface bg-lore-fill text-on-lore-fill'
			}
		},
		defaultVariants: { tone: 'default' }
	});

	export type CardTone = NonNullable<VariantProps<typeof cardVariants>['tone']>;
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import { cn } from '#lib/utils/cn.ts';

	let {
		tone = 'default',
		as = 'div',
		class: className,
		children,
		...restProps
	}: HTMLAttributes<HTMLElement> & {
		tone?: CardTone;
		as?: 'div' | 'section' | 'article';
		children: Snippet;
	} = $props();
</script>

<svelte:element
	this={as}
	data-slot="card"
	class={cn(cardVariants({ tone }), className)}
	{...restProps}
>
	{@render children()}
</svelte:element>
