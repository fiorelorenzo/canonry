<script lang="ts">
	/** The line under what creates an account: creating one accepts the terms (LOR-2214). */
	import { resolve } from '$app/paths';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { TERMS_URL } from '#lib/terms.ts';

	let { locale }: { locale: Locale } = $props();
	const t = $derived(messages(locale).auth.accept);
</script>

<p class="text-center text-meta text-ink-2">
	{t.before}<InlineLink href={TERMS_URL[locale]}>{t.terms}</InlineLink>{t.middle}<InlineLink
		href={resolve('privacy')}
	>
		{t.privacy}
	</InlineLink>{t.after}
</p>
