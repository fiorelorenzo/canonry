<script lang="ts">
	/**
	 * A direct link target as well as what the shell's sign-out control points at: signs the
	 * session out the moment this page mounts, then leaves by a full load. `onMount` runs once,
	 * client-side, which is the only place `authClient.signOut()` can run.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import Loader from '#lib/components/brand/Loader.svelte';
	import { endSession } from '#lib/components/shell/sign-out.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	const locale = $derived(page.data.locale as Locale);
	const t = $derived(messages(locale).auth.signOut);

	let failed = $state(false);

	async function leave() {
		failed = false;
		failed = !(await endSession((page.data.user as { id: string } | null)?.id));
	}

	onMount(() => void leave());
</script>

<svelte:head>
	<title>{tabTitle(t.title)}</title>
</svelte:head>

<AuthShell {locale} title={failed ? t.title : t.heading} side="none" switcher={false}>
	{#if failed}
		<Notice tone="danger" role="alert">{t.failed}</Notice>
		<Button class="h-13 w-full rounded-lg text-title" onclick={leave}>{t.retry}</Button>
	{:else}
		<div class="justify-self-start" aria-busy="true">
			<Loader label={t.heading} size={48} />
		</div>
	{/if}
</AuthShell>
