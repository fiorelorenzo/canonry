<script lang="ts">
	/** Why a generation was refused, and where to get credits when that is the reason. */
	import { resolve } from '$app/paths';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { refused, locale }: { refused: { words: string; outOfCredits: boolean }; locale: Locale } =
		$props();
</script>

<Notice tone="danger" class="mt-3" role="alert">
	{refused.words}
	{#if refused.outOfCredits}
		<InlineLink href={resolve('settings/billing')}>
			{messages(locale).universe.ask.noCredits.plans}
		</InlineLink>
	{/if}
</Notice>
