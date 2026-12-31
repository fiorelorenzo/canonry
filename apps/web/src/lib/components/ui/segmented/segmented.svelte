<script lang="ts" module>
	export type SegmentedOption = {
		value: string;
		label: string;
		/** A second line under the label, for a segment that needs a word of its own. */
		hint?: string;
	};
</script>

<script lang="ts">
	/**
	 * Decision O4 = B (docs/design/DECISIONS.md, "Round ten"), issue #286: a binary or
	 * ternary state gets a segmented control, and this is it. The other two shapes of
	 * that decision are `ui/select` (a vocabulary the product ships) and `ui/combobox`
	 * (a list drawn from the GM's own data).
	 *
	 * This is the one control in the set that is not shadcn-svelte, and the reason is
	 * in the markup rather than left to taste: it is a group of native
	 * `<input type="radio">` elements, so arrow-key roving, the focus ring, form reset
	 * and, above all, submitting the chosen value all come from the platform. I9 = C
	 * reserves components of our own for where the control layer has no answer, and
	 * shadcn-svelte's nearest shapes (RadioGroup, ToggleGroup) are both bits-ui widgets
	 * built out of buttons: they need JavaScript to carry a value at all, which is
	 * exactly what #286's first obligation makes every call site account for. A native
	 * radio group has nothing to account for.
	 *
	 * Each radio is nested inside its own label rather than sitting next to it, because
	 * Tailwind's `peer-checked:` compiles to a general sibling combinator: with several
	 * pairs in one flex row, checking the first segment would paint every segment after
	 * it. `has-checked:` scopes the same styling to the one label that contains the
	 * checked input.
	 *
	 * G1: every colour is a token, so the dark palette is this same markup under
	 * `[data-theme='dark']` rather than a second set of classes. `tabular-nums` keeps a
	 * segment from resizing when its label is a number. The selected segment is ink, and
	 * its second line inherits that segment's colour rather than taking the muted one.
	 */
	import { cn } from '#lib/utils/cn.js';
	import type { Snippet } from 'svelte';

	let {
		name,
		value = $bindable(),
		options,
		disabled = false,
		/** id of the element that names the group, for `aria-labelledby`. */
		labelledby,
		ariaLabel,
		onchange,
		/** id of the form the radios are fields of, when they are not inside it. */
		form,
		leading,
		class: className
	}: {
		name: string;
		value: string;
		options: readonly SegmentedOption[];
		disabled?: boolean;
		labelledby?: string;
		ariaLabel?: string;
		onchange?: (value: string) => void;
		form?: string;
		/** Drawn before a segment's label, such as a language's flag. */
		leading?: Snippet<[SegmentedOption]>;
		class?: string;
	} = $props();
</script>

<!-- `role="radiogroup"` supplies the accessible name and the grouping only: the
     children are real radios, so their roles and their checked state are the
     platform's own. -->
<div
	role="radiogroup"
	aria-labelledby={labelledby}
	aria-label={ariaLabel}
	data-slot="segmented"
	class={cn(
		'inline-flex flex-wrap items-stretch gap-0.5 rounded-lg border-[1.5px] border-transparent bg-control p-1 text-body',
		className
	)}
>
	{#each options as option (option.value)}
		<label
			data-slot="segmented-item"
			data-state={value === option.value ? 'on' : 'off'}
			class="flex min-h-9 cursor-pointer flex-col justify-center rounded-md px-3.5 py-1 text-center font-semibold text-ink-2 tabular-nums transition-all select-none hover:bg-frame-2 hover:text-ink active:scale-[0.96] has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus has-disabled:cursor-not-allowed has-disabled:opacity-45 pointer-coarse:min-h-11"
		>
			<input
				type="radio"
				id={`${name}-${option.value}`}
				{name}
				{form}
				{disabled}
				value={option.value}
				checked={value === option.value}
				onchange={() => {
					value = option.value;
					onchange?.(option.value);
				}}
				class="sr-only"
			/>
			{#if leading}
				<span class="inline-flex items-center justify-center gap-2">
					{@render leading(option)}
					{option.label}
				</span>
			{:else}
				{option.label}
			{/if}
			{#if option.hint}
				<span class="text-meta font-normal">{option.hint}</span>
			{/if}
		</label>
	{/each}
</div>
