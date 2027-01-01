<script lang="ts">
	/**
	 * SPEC.md §17, issue #122: the entry's own language, a claim about its text, in the writing
	 * room's menu. "Auto-detect" puts the entry back under detection; "Not sure / mixed" and the
	 * locales are the GM's own claim.
	 */
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { LOCALES, LOCALE_NAMES, messages, type Locale } from '#lib/i18n/index.ts';
	import type { LanguageSource } from '@canonry/db/schema';
	import { postAction } from './post-action.ts';

	let {
		language,
		languageSource,
		locale
	}: {
		language: Locale | null;
		languageSource: LanguageSource;
		locale: Locale;
	} = $props();
	let t = $derived(messages(locale).entry.language);

	let choice = $derived(languageSource === 'detected' ? 'auto' : (language ?? 'unsure'));
	const options = $derived([
		{ value: 'auto', label: t.autoDetect },
		...LOCALES.map((each) => ({ value: each as string, label: LOCALE_NAMES[each] })),
		{ value: 'unsure', label: t.unsure }
	]);
</script>

<DropdownMenu.Sub>
	<DropdownMenu.SubTrigger>
		{t.label}: {language ? LOCALE_NAMES[language] : t.unsure}
	</DropdownMenu.SubTrigger>
	<DropdownMenu.SubContent>
		<DropdownMenu.RadioGroup
			value={choice}
			onValueChange={(value) => void postAction('setLanguage', [['language', value]])}
		>
			{#each options as option (option.value)}
				<DropdownMenu.RadioItem value={option.value}>{option.label}</DropdownMenu.RadioItem>
			{/each}
		</DropdownMenu.RadioGroup>
	</DropdownMenu.SubContent>
</DropdownMenu.Sub>
