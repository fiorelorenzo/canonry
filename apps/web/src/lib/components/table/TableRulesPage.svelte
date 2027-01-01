<script lang="ts">
	/**
	 * LOR-2092: a rules page opened from the table, for a screen the players may see. It opens on
	 * its title; one press shows the text, and nothing remembers it.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import PenLineIcon from '@lucide/svelte/icons/pen-line';
	import RulesText from '#lib/components/rules/RulesText.svelte';
	import OnlyYou from '#lib/components/table/OnlyYou.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { tableRulesPath } from '#lib/table-view.ts';

	let {
		rulesPage,
		universeSlug,
		universeName,
		locale
	}: {
		rulesPage: { id: string; title: string };
		universeSlug: string;
		universeName: string;
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).table.rulesPage);

	let body = $state<string | null>(null);
	let loading = $state(false);
	let failed = $state(false);

	async function show() {
		loading = true;
		failed = false;
		try {
			const response = await fetch(resolve(`${tableRulesPath(universeSlug, rulesPage.id)}/text`));
			if (response.ok) body = ((await response.json()) as { body: string }).body;
			else failed = true;
		} catch {
			failed = true;
		} finally {
			loading = false;
		}
	}
</script>

<svelte:head><title>{tabTitle(rulesPage.title, universeName)}</title></svelte:head>

<Page width="working" title={rulesPage.title}>
	{#snippet actions()}
		<Button href={resolve(`w/${universeSlug}/table`)} variant="secondary" class="h-11">
			<ArrowLeftIcon aria-hidden="true" />
			{t.back}
		</Button>
	{/snippet}

	<div class="mb-4 flex flex-wrap items-center gap-2 text-meta text-muted">
		<span class="font-semibold text-ink-2">{t.label}</span>
		<OnlyYou {locale} />
	</div>
	<div class="mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-panel px-4 py-3">
		<p class="text-body text-ink-2" role="status">{body === null ? t.closed : t.open}</p>
		{#if body === null}
			<Button type="button" variant="secondary" class="h-11" busy={loading} onclick={show}>
				<EyeIcon aria-hidden="true" />
				{t.show}
			</Button>
		{:else}
			<Button type="button" variant="secondary" class="h-11" onclick={() => (body = null)}>
				<EyeOffIcon aria-hidden="true" />
				{t.hide}
			</Button>
		{/if}
	</div>
	{#if failed}
		<Notice tone="danger" class="mb-4" role="alert">{t.failed}</Notice>
	{/if}
	{#if body !== null}
		<RulesText {body} {locale} />
	{/if}

	<p class="mt-8">
		<Button
			href={resolve(`w/${universeSlug}/rules/${rulesPage.id}/edit`)}
			variant="ghost"
			class="h-11"
		>
			<PenLineIcon aria-hidden="true" />
			{t.edit}
		</Button>
	</p>
</Page>
