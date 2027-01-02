<script lang="ts">
	/**
	 * One rules page (LOR-2092): its title, where it came from and its text. Deleting asks first.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import PenLineIcon from '@lucide/svelte/icons/pen-line';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { Card } from '#lib/components/ui/card/index.ts';
	import RulesText from '#lib/components/rules/RulesText.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { ConfirmDialog } from '#lib/components/ui/confirm-dialog/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const t = $derived(messages(data.locale).rules);

	let asking = $state(false);
</script>

<svelte:head>
	<title>{tabTitle(data.page.title, data.current.name)}</title>
</svelte:head>

<Page
	width="working"
	title={data.page.title}
	crumbs={[
		{ label: data.current.name, href: resolve(`w/${data.current.slug}`) },
		{ label: t.title, href: `${resolve(`w/${data.current.slug}/entries`)}?view=rules` }
	]}
	description={`${data.page.from}. ${t.notForPlayers}`}
>
	{#snippet actions()}
		<Button variant="secondary" onclick={() => (asking = true)}>
			<Trash2Icon aria-hidden="true" />
			{t.delete}
		</Button>
		<Button href={resolve(`w/${data.current.slug}/rules/${data.page.id}/edit`)}>
			<PenLineIcon aria-hidden="true" />
			{t.edit}
		</Button>
	{/snippet}

	{#if form?.message}
		<Notice tone="warn" class="mb-4" role="alert">{form.message}</Notice>
	{/if}
	<Card as="article" class="mb-4 p-6 md:p-10 [&_.rules-text>:first-child]:mt-0">
		<RulesText body={data.page.body} locale={data.locale} />
	</Card>
</Page>

<ConfirmDialog
	bind:open={asking}
	title={t.deleteTitle(data.page.title)}
	body={t.deleteBody}
	confirmLabel={t.deleteConfirm}
	action="?/delete"
	fields={{ version: data.page.version }}
/>
