<script lang="ts">
	/**
	 * LOR-2014: a character drafted ahead is ready. The players may see this screen and nobody
	 * has read it, so it says only that; one press asks for it, and nothing remembers it.
	 */
	import { resolve } from '$app/paths';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import NpcDraft from '#lib/components/table/NpcDraft.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { PreparedDraft } from './types';

	let { place, universeSlug, locale }: { place: string; universeSlug: string; locale: Locale } =
		$props();

	const t = $derived(messages(locale).table.arrivals);

	let draft = $state<PreparedDraft | null>(null);
	let loading = $state(false);
	let failed = $state(false);

	async function show() {
		loading = true;
		failed = false;
		try {
			const response = await fetch(resolve(`w/${universeSlug}/table/prepared`));
			if (response.ok) draft = (await response.json()) as PreparedDraft;
			else failed = true;
		} catch {
			failed = true;
		} finally {
			loading = false;
		}
	}
</script>

<div class="flex flex-col items-start gap-2">
	<p class="text-body text-ink-2" role="status">{t.characterReady}</p>
	{#if draft}
		<Button type="button" variant="secondary" class="h-11" onclick={() => (draft = null)}>
			<EyeOffIcon aria-hidden="true" />
			{t.hideCharacter}
		</Button>
		<NpcDraft
			draft={{ name: draft.name, body: draft.body, place }}
			quote={draft.quote}
			scaffold={false}
			{universeSlug}
			{locale}
		/>
	{:else}
		<Button type="button" variant="secondary" class="h-11" busy={loading} onclick={show}>
			<EyeIcon aria-hidden="true" />
			{t.showCharacter}
		</Button>
	{/if}
	{#if failed}
		<Notice tone="danger" role="alert">{t.characterFailed}</Notice>
	{/if}
</div>
