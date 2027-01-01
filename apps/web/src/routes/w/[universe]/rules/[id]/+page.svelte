<script lang="ts">
	/**
	 * One rules page (LOR-2092): its title, where it came from and its text. Deleting asks first.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import PenLineIcon from '@lucide/svelte/icons/pen-line';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { Card } from '#lib/components/ui/card/index.ts';
	import RulesText from '#lib/components/rules/RulesText.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const t = $derived(messages(data.locale).rules);

	let asking = $state(false);
	let deleting = $state(false);
</script>

<svelte:head>
	<title>{tabTitle(data.page.title, data.current.name)}</title>
</svelte:head>

<Page width="working" title={data.page.title} description={`${data.page.from}. ${t.notForPlayers}`}>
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

<Dialog.Root bind:open={asking}>
	<Dialog.Content closeLabel={t.cancel}>
		<Dialog.Header>
			<Dialog.Title>{t.deleteTitle(data.page.title)}</Dialog.Title>
			<Dialog.Description>{t.deleteBody}</Dialog.Description>
		</Dialog.Header>
		<form
			method="POST"
			action="?/delete"
			use:enhance={() => {
				deleting = true;
				return async ({ result, update }) => {
					await update();
					// Refused: read what the page says now.
					if (result.type === 'failure') await invalidateAll();
					deleting = false;
					asking = false;
				};
			}}
		>
			<input type="hidden" name="version" value={data.page.version} />
			<Dialog.Footer>
				<Button type="button" variant="secondary" onclick={() => (asking = false)}>
					{t.cancel}
				</Button>
				<Button type="submit" variant="destructive" busy={deleting} busyLabel={t.deleting}>
					{t.deleteConfirm}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
