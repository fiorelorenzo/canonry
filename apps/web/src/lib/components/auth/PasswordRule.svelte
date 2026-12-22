<script lang="ts">
	/** The password's rule, said before it can be broken and counted down as the GM types. */
	import CheckIcon from '@lucide/svelte/icons/check';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { PASSWORD_MIN } from './password.ts';

	let { locale, value }: { locale: Locale; value: string } = $props();

	const t = $derived(messages(locale).auth.fields);
	const missing = $derived(PASSWORD_MIN - value.length);
</script>

{#if missing <= 0}
	<span class="inline-flex items-center gap-1.5 text-ok">
		<CheckIcon aria-hidden="true" class="size-3.5" />
		{t.passwordMet(PASSWORD_MIN)}
	</span>
{:else}
	{t.passwordRule(PASSWORD_MIN)}
	{value ? t.passwordMissing(missing) : ''}
{/if}
