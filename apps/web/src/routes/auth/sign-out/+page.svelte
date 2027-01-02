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
	import { sendAction } from '#lib/desk/send.ts';
	import { DeskQueue, waitingWorlds } from '#lib/desk/queue.ts';
	import UnsentLeave from '#lib/components/recording/UnsentLeave.svelte';
	import { endSession } from '#lib/components/shell/sign-out.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	const locale = $derived(page.data.locale as Locale);
	const t = $derived(messages(locale).auth.signOut);

	let failed = $state(false);
	/** Table actions this device still holds: asked about before they are erased. */
	let unsent = $state(0);
	let sending = $state(false);
	let stuck = $state(false);
	/** The table's queue is settled; what is left of a recording is asked about next. */
	let settled = $state(false);
	/** The recording's own question is on screen. */
	let asking = $state(false);

	const account = $derived((page.data.user as { id: string } | null)?.id);

	function held(): Map<string, number> {
		try {
			return account ? waitingWorlds(localStorage, account) : new Map();
		} catch {
			return new Map();
		}
	}

	const total = () => [...held().values()].reduce((sum, count) => sum + count, 0);

	async function leave() {
		failed = false;
		failed = !(await endSession(account));
	}

	/** Past the table's queue. With an account, `UnsentLeave` leaves once nothing of a
	 * recording is here. */
	function settle() {
		unsent = 0;
		settled = true;
		if (!account) void leave();
	}

	async function send() {
		sending = true;
		stuck = false;
		for (const slug of held().keys()) {
			await new DeskQueue({
				userId: account!,
				universeSlug: slug,
				send: (action) => sendAction(slug, action),
				changed: () => {}
			}).flush();
		}
		sending = false;
		unsent = total();
		if (unsent) stuck = true;
		else settle();
	}

	onMount(() => {
		unsent = total();
		if (!unsent) settle();
	});
</script>

<svelte:head>
	<title>{tabTitle(t.title)}</title>
</svelte:head>

<!-- "Signing out" only once nothing is being asked first. -->
<AuthShell
	{locale}
	title={failed || asking || unsent ? t.title : t.heading}
	side="none"
	switcher={false}
>
	{#if unsent}
		<p class="text-prose text-ink">{t.unsent(unsent)}</p>
		{#if stuck}
			<Notice tone="danger" role="alert">{t.unsentFailed}</Notice>
		{/if}
		<Button class="h-13 w-full rounded-lg text-title" busy={sending} onclick={send}>
			{t.send}
		</Button>
		<Button variant="ghost" class="h-13 w-full rounded-lg" onclick={settle}>{t.discard}</Button>
	{:else if failed}
		<Notice tone="danger" role="alert">{t.failed}</Notice>
		<Button class="h-13 w-full rounded-lg text-title" onclick={leave}>{t.retry}</Button>
	{:else}
		{#if account && settled}
			<UnsentLeave {account} {locale} bind:asking onLeave={() => void leave()} />
		{/if}
		{#if !asking}
			<div class="justify-self-start" aria-busy="true">
				<Loader label={t.heading} size={48} />
			</div>
		{/if}
	{/if}
</AuthShell>
