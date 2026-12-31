<script lang="ts">
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import CheckIcon from '@lucide/svelte/icons/check';

	let { universeSlug, locale }: { universeSlug: string; locale: Locale } = $props();

	let t = $derived(messages(locale).universe.players);
	let wikiPath = $derived(resolve(`p/${universeSlug}`));

	let copied = $state(false);
	let copyResetTimer: ReturnType<typeof setTimeout> | undefined;

	async function copyAddress() {
		try {
			// The whole address: it is what gets sent to the players.
			await navigator.clipboard.writeText(new URL(wikiPath, location.href).href);
		} catch {
			// Clipboard access can fail (permissions, a non-secure context) - the address
			// is still right there in the pill, selectable by hand, so a silent failure
			// costs nothing worth a toast over.
			return;
		}
		copied = true;
		clearTimeout(copyResetTimer);
		copyResetTimer = setTimeout(() => {
			copied = false;
		}, 2000);
	}
</script>

<!--
	The way into the players' wiki, the first and largest thing on the page. The address is
	copyable chrome, so it is a pill with a copy affordance. Guardrail 6 holds by
	construction: this only reads the address and opens it in a new tab, and no invitation
	exists anywhere in the product, which `invitationsNotice` says in one sentence.
-->

<Card class="flex flex-col items-start gap-4 p-6 md:p-8" role="group" aria-label={t.wikiLinkLabel}>
	<p class="font-serif text-head text-balance text-ink">{t.invitationsNotice}</p>
	<div class="flex w-full flex-wrap items-center gap-3">
		<Button href={wikiPath} target="_blank" rel="noopener" class="min-h-13 px-7 max-sm:w-full">
			{t.openWikiLink}
			<ExternalLinkIcon aria-hidden="true" />
		</Button>
		<button
			type="button"
			onclick={copyAddress}
			class="inline-flex min-h-13 items-center gap-2 rounded-md bg-control px-4 font-mono text-body break-all text-ink transition-all hover:bg-frame-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.96] max-sm:w-full max-sm:justify-center"
			aria-label={copied ? t.addressCopiedLabel : t.copyAddressLabel(wikiPath)}
		>
			<span>{wikiPath}</span>
			{#if copied}
				<CheckIcon aria-hidden="true" class="size-4 shrink-0 text-ok" />
			{:else}
				<CopyIcon aria-hidden="true" class="size-4 shrink-0" />
			{/if}
		</button>
	</div>
</Card>
