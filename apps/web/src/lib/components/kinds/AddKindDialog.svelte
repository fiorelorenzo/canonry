<script lang="ts">
	/**
	 * LOR-1230: adding a kind under an existing one. A name, the kind it sits under, and
	 * optionally the name in each other shipped language (`LOCALES`), written with the row so
	 * the first thing a bilingual GM sees is both names. The key is not asked for: the database
	 * derives it from the name and keeps it through renames, and a name that would take a
	 * shipped kind's key comes back as `shippedKeyError`.
	 *
	 * Nothing here touches canon. A new kind has no entries until a GM files one under it.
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
	import * as Select from '#lib/components/ui/select/index.ts';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import { LOCALES, LOCALE_NAMES, type Messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import type { AddKindResult } from './types.js';

	let {
		open = $bindable(false),
		t,
		form
	}: {
		open?: boolean;
		t: Messages['universe']['kinds'];
		form?: AddKindResult | undefined;
	} = $props();

	const kinds = getKindCatalogue();
	const nameOf = (key: string): string => kinds().label(key, t.entityTypeLabel);

	// Dialog content unmounts on close, so a reopen starts from a fresh default: the first
	// kind in the catalogue's own order.
	let parentKey = $state<string>(kinds().browsable()[0]?.key ?? 'place');
	const errorMessage = $derived(form && form.error ? form.error : undefined);
</script>

<Dialog bind:open>
	<DialogContent closeLabel={t.close}>
		<DialogHeader>
			<DialogTitle>{t.add.dialogTitle}</DialogTitle>
			<DialogDescription>{t.add.dialogDescription}</DialogDescription>
		</DialogHeader>
		<form
			method="POST"
			action="?/createEntityKind"
			class="flex flex-col gap-4"
			use:enhance={({ formData }) => {
				const label = String(formData.get('label') ?? '').trim();
				return async ({ result, update }) => {
					await update({ reset: result.type === 'success' });
					if (result.type === 'success') {
						toast(t.add.done(label));
						open = false;
					}
				};
			}}
		>
			<div class="flex flex-col gap-1.5">
				<Label for="add-kind-label">{t.add.labelField}</Label>
				<Input id="add-kind-label" name="label" required />
			</div>
			<div class="flex flex-col gap-1.5">
				<Label for="add-kind-parent">{t.add.parentField}</Label>
				<Select.Root type="single" name="parentKey" bind:value={parentKey}>
					<Select.Trigger id="add-kind-parent" class="w-full">
						{nameOf(parentKey)}
					</Select.Trigger>
					<Select.Content>
						<!-- The same kinds the New entry dialog and the filter offer: session and what
						     sits under it has no create path, so nothing is added beneath it here either. -->
						{#each kinds().browsable() as kind (kind.key)}
							<Select.Item value={kind.key} label={nameOf(kind.key)}>
								{nameOf(kind.key)}
							</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>
			<fieldset class="flex flex-col gap-2">
				<legend class="text-body font-medium text-ink">{t.add.translationsHeading}</legend>
				<p class="text-meta text-muted">{t.add.translationsHint}</p>
				{#each LOCALES as loc (loc)}
					<div class="flex flex-col gap-1.5">
						<Label for="add-kind-label-{loc}">{LOCALE_NAMES[loc]}</Label>
						<Input id="add-kind-label-{loc}" name="label_{loc}" />
					</div>
				{/each}
			</fieldset>
			{#if errorMessage}
				<p class="text-body text-danger" role="alert">{errorMessage}</p>
			{/if}
			<DialogFooter>
				<Button type="submit">{t.add.submit}</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>
