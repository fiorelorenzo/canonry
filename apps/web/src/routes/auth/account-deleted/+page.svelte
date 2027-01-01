<script lang="ts">
	/**
	 * `/auth/account-deleted` (#154): the landing page after the emailed confirmation link
	 * deletes the account. No form and no session check: the account it would check is gone.
	 */
	import { onMount } from 'svelte';
	import { forgetDeletedAccount } from '#lib/components/shell/sign-out.ts';
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const t = $derived(messages(data.locale).auth.accountDeleted);

	// The account's unsaved texts go with it.
	onMount(() => void forgetDeletedAccount());
</script>

<svelte:head>
	<title>{tabTitle(t.title)}</title>
</svelte:head>

<AuthShell locale={data.locale} title={t.title} subtitle={t.body} side="none">
	<Button variant="secondary" class="justify-self-start" href={resolve('/')}>{t.homeLink}</Button>
</AuthShell>
