<script lang="ts">
	import { resolve } from '$app/paths';
	import RulesEditor from '#lib/components/rules/RulesEditor.svelte';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<RulesEditor
	heading={messages(data.locale).rules.newTitle}
	universeSlug={data.current.slug}
	universeName={data.current.name}
	locale={data.locale}
	cancelHref={`${resolve(`w/${data.current.slug}/entries`)}?view=rules`}
	{form}
/>
