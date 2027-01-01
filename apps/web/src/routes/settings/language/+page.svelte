<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Flag } from '#lib/components/ui/flag/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { LOCALE_NAMES, LOCALES, messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).settings);
	const tDocs = $derived(messages(data.locale).docsLanguages);

	// Falls back to the negotiated active locale when nothing has been explicitly saved
	// yet, so the radio starts on whatever Accept-Language already picked rather than on
	// nothing - saving without changing anything is still a real, explicit choice.
	let selected = $derived(
		form?.accountLocale ?? (data.signedIn ? data.accountLocale : null) ?? data.locale
	);

	let saved = $state(false);
</script>

<p class="mt-4 max-w-xl text-body text-ink-2">
	{t.language.learnMorePrompt}
	<InlineLink href={resolve('docs/languages')}>{tDocs.title}</InlineLink>
</p>

{#if !data.signedIn}
	<p class="mt-6 text-body text-ink-2">
		<InlineLink href={resolve('auth/sign-in')}>{t.language.signInLink}</InlineLink>
		{t.language.signInPrompt}
	</p>
{:else}
	<form
		method="POST"
		class="mt-6 flex flex-col gap-3"
		use:enhance={() => {
			saved = false;
			return async ({ update }) => {
				await update();
				saved = true;
			};
		}}
	>
		<fieldset class="grid gap-3 sm:grid-cols-2">
			<legend class="sr-only">{t.language.title}</legend>
			{#each LOCALES as loc (loc)}
				<label
					class="flex min-h-20 cursor-pointer items-center gap-3 rounded-surface bg-panel px-5 py-4 transition-all active:scale-[0.98] has-[:checked]:bg-selected"
				>
					<input
						type="radio"
						name="locale"
						value={loc}
						checked={selected === loc}
						class="size-5 accent-primary"
					/>
					<Flag locale={loc} />
					<span class="font-serif text-title font-semibold text-ink">{LOCALE_NAMES[loc]}</span>
				</label>
			{/each}
		</fieldset>

		<div>
			<Button type="submit">{t.language.save}</Button>
		</div>

		{#if saved && !form?.error}
			<p class="text-body text-ink-2">{t.language.saved}</p>
		{/if}
		{#if form?.error}
			<p class="text-body text-danger">{form.error}</p>
		{/if}
	</form>
{/if}
