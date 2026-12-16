<script lang="ts">
	/**
	 * #192, the manual half of the resolver's `widen-proposed` (#189). Only ever adds
	 * entity types to `allowed_from`/`allowed_to` - already-admitted types render as a
	 * plain sentence, not disabled checkboxes, because a disabled checkbox does not
	 * submit its value at all and would silently drop an existing allowance the moment a
	 * GM touched the form. Checking a box here only ever means "add this", never "keep
	 * this".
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
	import type { Locale, Messages } from '#lib/i18n/index.ts';
	import type { RelationTypeCatalogueRow } from '@canonry/db';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { relationTypeDisplayLabel, type WidenActionResult } from './types.js';

	const kinds = getKindCatalogue();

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
		form?: WidenActionResult | undefined;
		onClose: () => void;
	} = $props();

	let open = $state(true);
	$effect(() => {
		if (!open) onClose();
	});

	const errorForThisType = $derived(
		form && form.action === 'widen' && form.typeId === type.id ? form.error : undefined
	);

	const addableFrom = $derived(
		kinds()
			.allKeys()
			.filter((et) => !kinds().admits(type.allowedFrom, et))
	);
	// A predicate whose object is a value has no range to add kinds to (LOR-1231).
	const hasRange = $derived(type.objectKind !== 'literal');
	const addableTo = $derived(
		hasRange
			? kinds()
					.allKeys()
					.filter((et) => !kinds().admits(type.allowedTo, et))
			: []
	);
</script>

<Dialog bind:open>
	<DialogContent closeLabel={t.close}>
		<DialogHeader>
			<DialogTitle>
				{t.widen.dialogTitle(relationTypeDisplayLabel(type, relationTypeLabel, locale))}
			</DialogTitle>
			<DialogDescription>{t.widen.dialogDescription}</DialogDescription>
		</DialogHeader>
		<form
			method="POST"
			action="?/widenRelationType"
			class="flex flex-col gap-4"
			use:enhance={() => {
				return async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'success') open = false;
				};
			}}
		>
			<input type="hidden" name="typeId" value={type.id} />

			<fieldset class="flex flex-col gap-2">
				<legend class="text-body font-medium text-ink">{t.widen.fromHeading}</legend>
				<p class="text-label text-muted">
					{t.widen.currentlyAdmits}: {type.allowedFrom
						.map((et) => kinds().label(et, t.entityTypeLabel))
						.join(', ')}
				</p>
				{#if addableFrom.length > 0}
					<div class="flex flex-wrap gap-3">
						{#each addableFrom as et (et)}
							<label class="flex items-center gap-1.5 text-body text-ink-2">
								<input type="checkbox" name="addFrom" value={et} class="size-4" />
								{t.widen.addOption(kinds().label(et, t.entityTypeLabel))}
							</label>
						{/each}
					</div>
				{/if}
			</fieldset>

			{#if hasRange}
				<fieldset class="flex flex-col gap-2">
					<legend class="text-body font-medium text-ink">{t.widen.toHeading}</legend>
					<p class="text-label text-muted">
						{t.widen.currentlyAdmits}: {type.allowedTo
							.map((et) => kinds().label(et, t.entityTypeLabel))
							.join(', ')}
					</p>
					{#if addableTo.length > 0}
						<div class="flex flex-wrap gap-3">
							{#each addableTo as et (et)}
								<label class="flex items-center gap-1.5 text-body text-ink-2">
									<input type="checkbox" name="addTo" value={et} class="size-4" />
									{t.widen.addOption(kinds().label(et, t.entityTypeLabel))}
								</label>
							{/each}
						</div>
					{/if}
				</fieldset>
			{/if}

			{#if addableFrom.length === 0 && addableTo.length === 0}
				<p class="text-body text-muted">{t.widen.noChangeError}</p>
			{/if}

			{#if errorForThisType}
				<p class="text-body text-danger">{errorForThisType}</p>
			{/if}

			<DialogFooter>
				<Button type="submit" disabled={addableFrom.length === 0 && addableTo.length === 0}>
					{t.widen.submit}
				</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>
