<script lang="ts">
	/**
	 * The one confirm for what cannot be taken back (docs/ux/GRAMMAR.md): the title names the
	 * thing, the body says what goes with it, and the press that does it says the verb. A
	 * reversible act takes no dialog: it happens, and a toast offers Undo.
	 */
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { confirmSubmit } from './confirm-submit.ts';

	let {
		open = $bindable(false),
		title,
		body,
		confirmLabel,
		action,
		fields = {},
		onDone
	}: {
		open?: boolean;
		title: string;
		body: string;
		confirmLabel: string;
		action: string;
		fields?: Record<string, string>;
		/** After the action said yes. */
		onDone?: () => void;
	} = $props();

	const t = $derived(messages(page.data.locale as Locale).controls);

	let busy = $state(false);
	let error = $state<string>();
	$effect(() => {
		if (open) error = undefined;
	});

	const submit = confirmSubmit({
		fallback: () => t.saveFailed,
		busy: (next) => (busy = next),
		error: (next) => (error = next),
		done: () => {
			open = false;
			onDone?.();
		}
	});
</script>

<Dialog.Root bind:open>
	<Dialog.Content closeLabel={t.cancel}>
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>{body}</Dialog.Description>
		</Dialog.Header>
		<form method="POST" {action} use:enhance={submit}>
			{#each Object.entries(fields) as [name, value] (name)}
				<input type="hidden" {name} {value} />
			{/each}
			{#if error}
				<p role="alert" class="mb-3 text-body text-danger">{error}</p>
			{/if}
			<Dialog.Footer>
				<Button type="button" variant="secondary" onclick={() => (open = false)}>
					{t.cancel}
				</Button>
				<Button type="submit" variant="destructive" {busy}>{confirmLabel}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
