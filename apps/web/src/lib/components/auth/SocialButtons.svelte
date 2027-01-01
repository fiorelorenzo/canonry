<script lang="ts">
	/**
	 * The providers this deployment configured, on sign-in and sign-up. They stay on
	 * `authClient`: `type="button"` with an `onclick`, no form submit and no field of their
	 * own, so nothing of theirs can reach a URL (#262).
	 */
	import { resolve } from '$app/paths';
	import { authClient } from '#lib/auth-client.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import ProviderMark from './ProviderMark.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		locale,
		providers,
		next = null
	}: {
		locale: Locale;
		providers: readonly string[];
		/** The page a signed-out visit was for, to come back to. */
		next?: string | null;
	} = $props();

	const t = $derived(messages(locale).auth.signIn);
	// Brand names, never translated (SPEC.md §17).
	const NAMES: Record<string, string> = { github: 'GitHub', google: 'Google' };
	let failed = $state<string | null>(null);

	async function carryOn(provider: string) {
		failed = null;
		const { error } = await authClient.signIn.social({
			provider,
			callbackURL: next ?? resolve('/')
		});
		if (error) failed = t.providerFailed(NAMES[provider] ?? provider);
	}
</script>

{#if providers.length > 0}
	<div class="grid gap-2">
		{#each providers as provider (provider)}
			<Button
				type="button"
				variant="secondary"
				class="h-13 w-full rounded-lg text-title"
				onclick={() => carryOn(provider)}
			>
				<ProviderMark {provider} />
				{t.continueWith(NAMES[provider] ?? provider)}
			</Button>
		{/each}
	</div>
	{#if failed}
		<Notice tone="danger" role="alert">{failed}</Notice>
	{/if}
	<div class="flex items-center gap-3 text-meta text-muted">
		<span class="h-px flex-1 bg-line"></span>
		{t.orDivider}
		<span class="h-px flex-1 bg-line"></span>
	</div>
{/if}
