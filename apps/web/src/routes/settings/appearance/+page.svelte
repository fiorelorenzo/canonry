<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let saving = $state(false);

	const t = $derived(messages(data.locale).settings);

	const OPTIONS = $derived([
		{ value: 'light', label: t.appearance.light },
		{ value: 'dark', label: t.appearance.dark },
		{ value: 'system', label: t.appearance.system }
	] as const);

	let selected = $derived(form?.themePreference ?? data.themePreference);
</script>

<form
	method="POST"
	class="mt-6 flex flex-col gap-3"
	use:enhance={() => {
		saving = true;
		return async ({ update }) => {
			await update();
			saving = false;
		};
	}}
>
	<fieldset class="grid gap-3 sm:grid-cols-3">
		<legend class="sr-only">{t.appearance.title}</legend>
		{#each OPTIONS as option (option.value)}
			<label
				class="flex min-h-20 cursor-pointer items-center gap-3 rounded-surface bg-panel px-5 py-4 transition-all active:scale-[0.98] has-[:checked]:bg-selected"
			>
				<input
					type="radio"
					name="preference"
					value={option.value}
					checked={selected === option.value}
					class="size-5 accent-primary"
				/>
				<span class="font-serif text-title font-semibold text-ink">{option.label}</span>
			</label>
		{/each}
	</fieldset>

	<div>
		<Button type="submit" busy={saving} busyLabel={t.appearance.saving}>
			{t.appearance.save}
		</Button>
	</div>

	{#if form?.error}
		<p class="text-body text-danger">{form.error}</p>
	{/if}
</form>
