<script lang="ts">
	/**
	 * A direct link target as well as what the shell's sign-out control points at: signs the
	 * session out the moment this page mounts, then leaves by a full load. A recording still on
	 * this device is asked about first (LOR-2284).
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import Loader from '#lib/components/brand/Loader.svelte';
	import UnsentLeave from '#lib/components/recording/UnsentLeave.svelte';
	import { endSession } from '#lib/components/shell/sign-out.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	const locale = $derived(page.data.locale as Locale);
	const t = $derived(messages(locale).auth.signOut);

	let failed = $state(false);
	let asking = $state(false);

	const account = $derived((page.data.user as { id: string } | null)?.id);

	async function leave() {
		failed = false;
		failed = !(await endSession(account));
	}

	// With an account, `UnsentLeave` leaves once nothing of a recording is here.
	onMount(() => {
		if (!account) void leave();
	});
</script>

<svelte:head>
	<title>{tabTitle(t.title)}</title>
</svelte:head>

<AuthShell {locale} title={failed ? t.title : t.heading} side="none" switcher={false}>
	{#if failed}
		<Notice tone="danger" role="alert">{t.failed}</Notice>
		<Button class="h-13 w-full rounded-lg text-title" onclick={leave}>{t.retry}</Button>
	{:else}
		{#if account}
			<UnsentLeave {account} {locale} bind:asking onLeave={() => void leave()} />
		{/if}
		{#if !asking}
			<div class="justify-self-start" aria-busy="true">
				<Loader label={t.heading} size={48} />
			</div>
		{/if}
	{/if}
</AuthShell>
