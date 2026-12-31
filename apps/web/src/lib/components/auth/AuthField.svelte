<script lang="ts">
	/**
	 * One field of an account form: its label, the input, what is wrong with it beside it, and
	 * the rule it has to meet, said before anything is wrong.
	 */
	import type { Snippet } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';

	let {
		id,
		label,
		error,
		value = $bindable(''),
		type = 'text',
		aside,
		hint,
		...rest
	}: Omit<HTMLInputAttributes, 'type' | 'value' | 'id' | 'files'> & {
		id: string;
		label: string;
		error?: string;
		value?: string;
		type?: 'text' | 'email' | 'password';
		/** Beside the label, such as the forgotten-password link. */
		aside?: Snippet;
		hint?: Snippet;
	} = $props();

	const describedBy = $derived(
		[error ? `${id}-error` : '', hint ? `${id}-hint` : ''].join(' ').trim() || undefined
	);
</script>

<div class="grid gap-1.5">
	<div class="flex items-baseline justify-between gap-3">
		<Label for={id}>{label}</Label>
		{@render aside?.()}
	</div>
	<Input
		class="h-12"
		{id}
		{type}
		bind:value
		aria-invalid={error ? true : undefined}
		aria-describedby={describedBy}
		{...rest}
	/>
	{#if error}
		<p id="{id}-error" class="flex items-start gap-1.5 text-meta text-danger">
			<CircleAlertIcon aria-hidden="true" class="mt-0.5 size-3.5 flex-none" />
			<span>{error}</span>
		</p>
	{/if}
	{#if hint}
		<div id="{id}-hint" class="text-meta text-muted">{@render hint()}</div>
	{/if}
</div>
