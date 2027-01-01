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
	import { sendAction } from '#lib/desk/send.ts';
	import { DeskQueue, waitingWorlds } from '#lib/desk/queue.ts';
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

	const userId = () => (page.data.user as { id: string } | null)?.id;

	function held(): Map<string, number> {
		const id = userId();
		try {
			return id ? waitingWorlds(localStorage, id) : new Map();
		} catch {
			return new Map();
		}
	}

	const total = () => [...held().values()].reduce((sum, count) => sum + count, 0);

	async function leave() {
		failed = false;
		unsent = 0;
		failed = !(await endSession(userId()));
	}

	async function send() {
		sending = true;
		stuck = false;
		for (const slug of held().keys()) {
			await new DeskQueue({
				userId: userId()!,
				universeSlug: slug,
				send: (action) => sendAction(slug, action),
				changed: () => {}
			}).flush();
		}
		sending = false;
		unsent = total();
		if (unsent) stuck = true;
		else await leave();
	}

	onMount(() => {
		unsent = total();
		if (!unsent) void leave();
	});
</script>

<svelte:head>
	<title>{tabTitle(t.title)}</title>
</svelte:head>

<AuthShell {locale} title={failed ? t.title : t.heading} side="none" switcher={false}>
	{#if unsent}
		<p class="text-prose text-ink">{t.unsent(unsent)}</p>
		{#if stuck}
			<Notice tone="danger" role="alert">{t.unsentFailed}</Notice>
		{/if}
		<Button class="h-13 w-full rounded-lg text-title" busy={sending} onclick={send}>
			{t.send}
		</Button>
		<Button variant="ghost" class="h-13 w-full rounded-lg" onclick={leave}>{t.discard}</Button>
	{:else if failed}
		<Notice tone="danger" role="alert">{t.failed}</Notice>
		<Button class="h-13 w-full rounded-lg text-title" onclick={leave}>{t.retry}</Button>
	{:else}
		<div class="justify-self-start" aria-busy="true">
			<Loader label={t.heading} size={48} />
		</div>
	{/if}
</AuthShell>
