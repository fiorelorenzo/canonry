<script lang="ts" module>
	import { type VariantProps } from 'tailwind-variants';
	import { tv } from '#lib/utils/cn.ts';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleXIcon from '@lucide/svelte/icons/circle-x';
	import InfoIcon from '@lucide/svelte/icons/info';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import WaypointsIcon from '@lucide/svelte/icons/waypoints';

	/* A status is told by colour, icon and words, never by one of them alone. The words
	 * are the children; every status tone brings its icon with it, so a call site cannot
	 * drop it by accident. `secondary` is a label that is not a status (a kind, an
	 * author, a count) and has an icon only when the caller gives one. `lore` is what
	 * belongs to the Loremaster and nothing else, and carries the dashed line with its
	 * colour (RD3). */
	export const badgeVariants = tv({
		base: 'gap-1 rounded-full border-[1.5px] border-transparent px-2.5 py-0.5 text-meta font-semibold [&>svg]:size-3.5 inline-flex w-fit shrink-0 items-center justify-center overflow-hidden whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:shrink-0',
		variants: {
			variant: {
				secondary: 'bg-panel-2 text-ink-2',
				ok: 'bg-ok-bg text-ok',
				warn: 'bg-warn-bg text-warn',
				danger: 'bg-danger-bg text-danger',
				info: 'bg-info-bg text-info',
				lore: 'border-dashed border-lore-line bg-lore-bg text-lore'
			}
		},
		defaultVariants: {
			variant: 'secondary'
		}
	});

	export type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

	const TONE_ICON = {
		secondary: undefined,
		ok: CircleCheckIcon,
		warn: TriangleAlertIcon,
		danger: CircleXIcon,
		info: InfoIcon,
		lore: WaypointsIcon
	};
</script>

<script lang="ts">
	import { cn, type WithElementRef } from '#lib/utils/cn.js';
	import type { Component } from 'svelte';
	import type { HTMLAnchorAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		href,
		class: className,
		variant = 'secondary',
		icon,
		children,
		...restProps
	}: WithElementRef<HTMLAnchorAttributes> & {
		variant?: BadgeVariant;
		/** Replaces the tone's own icon, or gives a neutral badge one. */
		icon?: Component;
	} = $props();

	const Icon = $derived(icon ?? TONE_ICON[variant]);
</script>

<svelte:element
	this={href ? 'a' : 'span'}
	bind:this={ref}
	data-slot="badge"
	{href}
	class={cn(badgeVariants({ variant }), className)}
	{...restProps}
>
	{#if Icon}
		<Icon aria-hidden="true" />
	{/if}
	{@render children?.()}
</svelte:element>
