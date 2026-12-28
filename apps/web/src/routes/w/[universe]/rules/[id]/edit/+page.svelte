<script lang="ts">
	import { resolve } from '$app/paths';
	import RulesEditor from '#lib/components/rules/RulesEditor.svelte';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

{#key data.page.id}
	<RulesEditor
		heading={messages(data.locale).rules.editTitle}
		universeSlug={data.current.slug}
		universeName={data.current.name}
		locale={data.locale}
		page={data.page}
		cancelHref={resolve(`w/${data.current.slug}/rules/${data.page.id}`)}
		{form}
	/>
{/key}
