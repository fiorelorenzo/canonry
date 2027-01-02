<script lang="ts">
	/** The docs hub (#110): the import guides, connecting an assistant (LOR-1252), issue #131's
	 * "what we translate" page and the privacy page. */
	import { tabTitle } from '#lib/tab-title.ts';
	import FolderInputIcon from '@lucide/svelte/icons/folder-input';
	import PlugIcon from '@lucide/svelte/icons/plug';
	import LanguagesIcon from '@lucide/svelte/icons/languages';
	import ShieldIcon from '@lucide/svelte/icons/shield';
	import { resolve } from '$app/paths';
	import DocLinks from '#lib/components/docs/DocLinks.svelte';
	import DocPage from '#lib/components/docs/DocPage.svelte';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let t = $derived(messages(data.locale).docs);
</script>

<svelte:head>
	<title>{tabTitle(t.hub.browserTitle)}</title>
</svelte:head>

<DocPage title={t.hub.title} plain>
	<p class="max-w-measure text-body text-ink-2">
		{messages(data.locale).settings.billing.costs.rule}
	</p>
	<DocLinks
		links={[
			{
				href: resolve('docs/import'),
				title: t.hub.importTitle,
				text: t.hub.importText,
				icon: FolderInputIcon
			},
			{
				href: resolve('docs/assistants'),
				title: t.hub.assistantsTitle,
				text: t.hub.assistantsText,
				icon: PlugIcon
			},
			{
				href: resolve('docs/languages'),
				title: t.hub.languagesTitle,
				text: t.hub.languagesText,
				icon: LanguagesIcon
			},
			{
				href: resolve('privacy'),
				title: t.hub.privacyTitle,
				text: t.hub.privacyText,
				icon: ShieldIcon
			}
		]}
	/>
</DocPage>
