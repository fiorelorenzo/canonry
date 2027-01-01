<script lang="ts" module>
	import { type VariantProps } from 'tailwind-variants';
	import { tv } from '#lib/utils/cn.ts';
	import { cn, type WithElementRef } from '#lib/utils/cn.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	/* The variant names are shadcn's and every call site spells them: `default` is the
	 * primary ink action, `secondary` a fill that differs from what it stands on, `ghost`
	 * the quiet one, `destructive` danger. `lore` is the Loremaster's amber, for asking
	 * him to do something and for nothing else (RD3): never for accepting, saving or
	 * navigating. A press shrinks the button. The transparent border is what forced
	 * colours draw it with. */
	export const buttonVariants = tv({
		base: "rounded-md border-[1.5px] border-transparent text-body font-semibold group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all ease-arrive select-none active:not-aria-[haspopup]:scale-[0.96] disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45 aria-busy:cursor-progress aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
		variants: {
			variant: {
				default: 'bg-primary text-primary-foreground hover:bg-primary-hover',
				secondary: 'bg-control text-ink hover:bg-frame-2 aria-expanded:bg-frame-2',
				ghost: 'text-ink hover:bg-control aria-expanded:bg-control',
				destructive: 'bg-danger-bg text-danger hover:bg-danger hover:text-destructive-foreground',
				lore: 'bg-lore-bg text-lore hover:bg-lore-fill hover:text-on-lore-fill',
				link: 'text-primary underline-offset-4 hover:underline'
			},
			size: {
				default: 'min-h-11 gap-2 px-5 py-1',
				sm: 'min-h-9 gap-1.5 px-3.5 pointer-coarse:min-h-11',
				icon: 'size-11'
			}
		},
		defaultVariants: {
			variant: 'default',
			size: 'default'
		}
	});

	export type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];
	export type ButtonSize = VariantProps<typeof buttonVariants>['size'];

	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<HTMLAnchorAttributes> & {
			variant?: ButtonVariant;
			size?: ButtonSize;
			/** The action is running. The button keeps the width it had, shows the mark
			 * in its middle and ignores presses; it stays focusable, so the keyboard is
			 * not thrown off the control that was just used. Buttons only, not links. */
			busy?: boolean;
			/** What is happening, shown beside the mark while busy. Its room is reserved
			 * from the start, so the width never changes. */
			busyLabel?: string;
			/** The key that does the same thing, shown as a keycap (never on a phone,
			 * which has no keys). The caller owns the key handling. */
			hint?: string;
		};

	/* The mark's own small cut, traced while the action runs. Spread rather than
	 * spelled so the button does not restate the mark's prop list. */
	const BUSY_MARK = { size: 16, tone: 'current', live: true } as const;
</script>

<script lang="ts">
	import Mark from '#lib/components/brand/Mark.svelte';

	let {
		class: className,
		variant = 'default',
		size = 'default',
		ref = $bindable(null),
		href = undefined,
		type = 'button',
		disabled,
		busy = false,
		busyLabel,
		hint,
		onclick,
		children,
		...restProps
	}: ButtonProps = $props();
</script>

{#snippet label()}
	{@render children?.()}
	{#if hint}
		<kbd
			class="hidden min-w-5 rounded border border-current px-1 text-center font-sans text-meta leading-tight font-medium opacity-75 sm:pointer-fine:inline-block"
			aria-hidden="true"
		>
			{hint}
		</kbd>
	{/if}
{/snippet}

<!-- eslint-disable svelte/no-navigation-without-resolve -- this is the generic button, so
     `href` is whatever a caller passed; every call site resolves its own path. -->
{#if href}
	<a
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		href={disabled ? undefined : href}
		aria-disabled={disabled}
		aria-keyshortcuts={hint}
		role={disabled ? 'link' : undefined}
		tabindex={disabled ? -1 : undefined}
		{onclick}
		{...restProps}
	>
		{@render label()}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{:else}
	<button
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		{type}
		{disabled}
		aria-busy={busy || undefined}
		aria-keyshortcuts={hint}
		onclick={busy ? (event) => event.preventDefault() : onclick}
		{...restProps}
	>
		{#if busy || busyLabel}
			<!-- Both states share one cell, so the button is as wide as the wider of the
			     two whichever one shows. Without a busy label the idle one stays in the
			     accessibility tree and keeps naming the button. -->
			<span class="grid items-center justify-items-center">
				<span
					class={[
						'col-start-1 row-start-1 inline-flex items-center gap-2',
						busy && (busyLabel ? 'invisible' : 'opacity-0')
					]}
				>
					{@render label()}
				</span>
				<span
					class={['col-start-1 row-start-1 inline-flex items-center gap-2', !busy && 'invisible']}
				>
					<span class="inline-flex" aria-hidden="true"><Mark {...BUSY_MARK} /></span>
					{busyLabel}
				</span>
			</span>
		{:else}
			{@render label()}
		{/if}
	</button>
{/if}
