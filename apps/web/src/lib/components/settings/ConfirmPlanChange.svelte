<script lang="ts">
	/**
	 * LOR-2182: a button that changes what an account pays, and the question it asks first.
	 * The question opens with the focus on the way back, so an Enter that was meant for the
	 * button under it confirms nothing.
	 */
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { Button, type ButtonVariant } from '#lib/components/ui/button/index.ts';
	import {
		Dialog,
		DialogClose,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle,
		DialogTrigger
	} from '#lib/components/ui/dialog/index.ts';

	let {
		label,
		variant = 'default',
		class: className,
		title,
		lines,
		confirmLabel,
		backLabel,
		action,
		fields,
		busy,
		submit,
		onopen
	}: {
		/** The button on the page. */
		label: string;
		variant?: ButtonVariant;
		class?: string;
		title: string;
		/** What happens if it is confirmed, one paragraph each. */
		lines: string[];
		confirmLabel: string;
		backLabel: string;
		action: string;
		/** What the form posts: the choice, and what the page showed when it was made. */
		fields: Record<string, string | number | undefined>;
		busy: boolean;
		submit: SubmitFunction;
		onopen?: (() => void) | undefined;
	} = $props();

	let open = $state(false);
</script>

<Dialog
	bind:open
	onOpenChange={(next) => {
		if (next) onopen?.();
	}}
>
	<DialogTrigger>
		{#snippet child({ props })}
			<Button {...props} {variant} class={className} {busy}>{label}</Button>
		{/snippet}
	</DialogTrigger>
	<DialogContent closeLabel={backLabel} showCloseButton={false}>
		<DialogHeader>
			<DialogTitle class="font-display text-head text-ink">{title}</DialogTitle>
			<DialogDescription class="flex flex-col gap-2 text-body text-ink-2">
				{#each lines as line (line)}
					<p>{line}</p>
				{/each}
			</DialogDescription>
		</DialogHeader>
		<form
			method="POST"
			{action}
			use:enhance={async (input) => {
				const after = await submit(input);
				return async (outcome) => {
					await after?.(outcome);
					open = false;
				};
			}}
		>
			{#each Object.entries(fields) as [name, value] (name)}
				{#if value !== undefined}
					<input type="hidden" {name} {value} />
				{/if}
			{/each}
			<DialogFooter>
				<!-- First in the document, so it is what the dialog focuses. -->
				<DialogClose>
					{#snippet child({ props })}
						<Button {...props} variant="secondary" class="h-11">{backLabel}</Button>
					{/snippet}
				</DialogClose>
				<!-- The second press of a double click lands here and is not an answer. -->
				<Button
					type="submit"
					class="h-11"
					variant={variant === 'destructive' ? 'destructive' : 'default'}
					{busy}
					onclick={(event: MouseEvent) => {
						if (event.detail > 1) event.preventDefault();
					}}
				>
					{confirmLabel}
				</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>
