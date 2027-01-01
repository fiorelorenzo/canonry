<script lang="ts">
	/**
	 * #192, SPEC.md §4.2: one row holds both labels, so editing is one form for both
	 * sides and for their translations (#198) rather than edits that could drift. Opened for exactly one row at a time
	 * by the parent (`RelationCatalogue.svelte`), which owns which row is being renamed;
	 * this component only renders the form and closes itself on a successful submit.
	 */
	import { enhance } from '$app/forms';
	import {
		Dialog,
		DialogContent,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '#lib/components/ui/dialog/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { LOCALES, LOCALE_NAMES, type Locale, type Messages } from '#lib/i18n/index.ts';
	import type { RelationTypeCatalogueRow } from '@canonry/db';
	import { relationTypeDisplayLabel, type RenameActionResult } from './types.js';

	let {
		type,
		t,
		relationTypeLabel,
		locale,
		form,
		onClose
	}: {
		type: RelationTypeCatalogueRow;
		t: Messages['universe']['relations'];
		relationTypeLabel: Messages['relationTypeLabel'];
		locale: Locale;
		form?: RenameActionResult | undefined;
		onClose: () => void;
	} = $props();

	let open = $state(true);
	$effect(() => {
		if (!open) onClose();
	});

	const errorForThisType = $derived(
		form && form.action === 'rename' && form.typeId === type.id ? form.error : undefined
	);
</script>

<Dialog bind:open>
	<DialogContent closeLabel={t.close} class="max-h-[85dvh] overflow-y-auto">
		<DialogHeader>
			<DialogTitle>
				{t.rename.dialogTitle(relationTypeDisplayLabel(type, relationTypeLabel, locale))}
			</DialogTitle>
		</DialogHeader>
		<form
			method="POST"
			action="?/renameRelationType"
			class="flex flex-col gap-4"
			use:enhance={() => {
				return async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'success') open = false;
				};
			}}
		>
			<input type="hidden" name="typeId" value={type.id} />
			<div class="flex flex-col gap-1.5">
				<Label for="rename-label">{t.rename.labelField}</Label>
				<Input id="rename-label" name="label" required value={type.label} />
			</div>
			<div class="flex flex-col gap-1.5">
				<Label for="rename-inverse-label">{t.rename.inverseLabelField}</Label>
				<Input id="rename-inverse-label" name="inverseLabel" required value={type.inverseLabel} />
			</div>
			<details>
				<summary class="cursor-pointer text-body text-ink-2">{t.translate.heading}</summary>
				<p class="mt-2 text-meta text-muted">{t.translate.dialogDescription}</p>
				{#each LOCALES as loc (loc)}
					<fieldset class="mt-3 grid gap-3 sm:grid-cols-2">
						<legend class="mb-1.5 text-body font-medium text-ink">{LOCALE_NAMES[loc]}</legend>
						<div class="flex flex-col gap-1.5">
							<Label for="translate-label-{loc}">{t.translate.labelField}</Label>
							<Input
								id="translate-label-{loc}"
								name="label_{loc}"
								value={type.labels?.[loc]?.label ?? ''}
							/>
						</div>
						<div class="flex flex-col gap-1.5">
							<Label for="translate-inverse-label-{loc}">{t.translate.inverseLabelField}</Label>
							<Input
								id="translate-inverse-label-{loc}"
								name="inverseLabel_{loc}"
								value={type.labels?.[loc]?.inverseLabel ?? ''}
							/>
						</div>
					</fieldset>
				{/each}
			</details>
			{#if errorForThisType}
				<p class="text-body text-danger">{errorForThisType}</p>
			{/if}
			<DialogFooter>
				<Button type="submit">{t.rename.submit}</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>
