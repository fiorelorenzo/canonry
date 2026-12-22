<script lang="ts">
	/**
	 * The interface language on the account pages (SPEC.md §17): there is no account yet to
	 * hold a preference, so choosing sets the `canonry_locale` cookie (`negotiateLocale`'s
	 * second rung), through the page's own `?/setLocale` action.
	 *
	 * RD13: each language by its own name with a drawn flag. Native radios, so without
	 * scripting the chosen one still posts, with the button the `noscript` adds.
	 */
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Flag } from '#lib/components/ui/flag/index.ts';
	import { Segmented } from '#lib/components/ui/segmented/index.ts';
	import { LOCALE_NAMES, LOCALES, messages, type Locale } from '#lib/i18n/index.ts';
	import { localeAction } from './locale-action.ts';

	let { locale, class: className }: { locale: Locale; class?: string } = $props();

	const options = LOCALES.map((loc) => ({ value: loc, label: LOCALE_NAMES[loc] }));

	// svelte-ignore state_referenced_locally
	let value = $state<string>(locale);
	let formEl: HTMLFormElement | undefined;
</script>

<form
	bind:this={formEl}
	method="POST"
	action={localeAction(page.url.search)}
	use:enhance={() => {
		return async ({ result }) => {
			// A refused choice goes back to the language still in effect. An accepted one only
			// reloads the data, so what the form on the page holds and says stays where it is.
			if (result.type !== 'success') value = locale;
			else await refreshAll();
		};
	}}
	class={['flex items-center gap-2', className]}
>
	<Segmented
		name="locale"
		bind:value
		{options}
		ariaLabel={messages(locale).auth.languageSwitcher.label}
		onchange={() => formEl?.requestSubmit()}
		class="text-meta"
	>
		{#snippet leading(option)}
			<Flag locale={option.value as Locale} />
		{/snippet}
	</Segmented>
	<noscript>
		<Button type="submit" variant="secondary" size="sm">{messages(locale).controls.apply}</Button>
	</noscript>
</form>
