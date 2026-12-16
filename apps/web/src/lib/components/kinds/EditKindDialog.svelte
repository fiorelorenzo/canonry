<script lang="ts">
	/**
	 * LOR-1230: rename a universe's own kind, word it in each language, or delete it. The key
	 * never changes, so every entry, proposal and index point that names the kind keeps
	 * pointing at it through a rename. Deleting is refused by the server while anything
	 * depends on the kind (entries, kinds under it, a relation type naming it); the dialog says
	 * so up front for the two cases it can see (`usageCount`, `childCount`, `pendingProposalCount`) and shows the
	 * server's own answer for the third.
	 */
	import { enhance } from '$app/forms';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '#lib/components/ui/dialog/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { LOCALES, LOCALE_NAMES, type Messages } from '#lib/i18n/index.ts';
	import type { DeleteKindResult, EditKindResult, KindRowView } from './types.js';

	let {
		row,
		t,
		form,
		onClose
	}: {
		row: KindRowView;
		t: Messages['universe']['kinds'];
		form?: EditKindResult | DeleteKindResult | undefined;
		onClose: () => void;
	} = $props();

	let open = $state(true);
	$effect(() => {
		if (!open) onClose();
	});

	const errorForThisKind = $derived(
		form && form.kindId === row.id && form.error ? form.error : undefined
	);
	const blocked = $derived(
		row.usageCount > 0 || row.childCount > 0 || row.pendingProposalCount > 0
	);
</script>

<Dialog bind:open>
	<DialogContent closeLabel={t.close}>
		<DialogHeader>
			<DialogTitle>{t.edit.dialogTitle(row.label)}</DialogTitle>
			<DialogDescription>{t.edit.dialogDescription}</DialogDescription>
		</DialogHeader>
		<form
			method="POST"
			action="?/editEntityKind"
			class="flex flex-col gap-4"
			use:enhance={() => {
				return async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'success') open = false;
				};
			}}
		>
			<input type="hidden" name="kindId" value={row.id} />
			<div class="flex flex-col gap-1.5">
				<Label for="edit-kind-label">{t.edit.labelField}</Label>
				<Input id="edit-kind-label" name="label" value={row.label} required />
			</div>
			<fieldset class="flex flex-col gap-2">
				<legend class="text-body font-medium text-ink">{t.edit.translationsHeading}</legend>
				<p class="text-label text-muted">{t.edit.translationsHint}</p>
				{#each LOCALES as loc (loc)}
					<div class="flex flex-col gap-1.5">
						<Label for="edit-kind-label-{loc}">{LOCALE_NAMES[loc]}</Label>
						<Input id="edit-kind-label-{loc}" name="label_{loc}" value={row.labels?.[loc] ?? ''} />
					</div>
				{/each}
			</fieldset>
			{#if errorForThisKind}
				<p class="text-body text-danger" role="alert">{errorForThisKind}</p>
			{/if}
			<DialogFooter>
				<Button type="submit">{t.edit.submit}</Button>
			</DialogFooter>
		</form>

		<form
			method="POST"
			action="?/deleteEntityKind"
			class="flex flex-col gap-2 border-t border-line pt-4"
			use:enhance={() => {
				return async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'success') open = false;
				};
			}}
		>
			<input type="hidden" name="kindId" value={row.id} />
			<h3 class="text-body font-semibold text-ink">{t.remove.heading}</h3>
			<p class="text-body text-ink-2">
				{blocked
					? t.remove.blockedDescription(row.usageCount, row.childCount, 0, row.pendingProposalCount)
					: t.remove.description}
			</p>
			<div>
				<Button type="submit" variant="destructive" disabled={blocked}>{t.remove.submit}</Button>
			</div>
		</form>
	</DialogContent>
</Dialog>
