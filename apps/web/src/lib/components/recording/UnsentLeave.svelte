<!--
	LOR-2284: signing out with a recording still on this device. It is sent first or deleted, as the
	GM says; either way the account's line and its key leave this browser.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { recorder } from './recording.svelte.ts';
	import { unsentOf } from './storage.ts';

	let {
		account,
		locale,
		onLeave,
		asking = $bindable(false)
	}: {
		account: string;
		locale: Locale;
		/** Signs out, once nothing of a recording is left here. */
		onLeave: () => void;
		/** True while the GM is asked, and nothing is being signed out. */
		asking?: boolean;
	} = $props();

	const t = $derived(messages(locale).recording);

	let busy = $state<'send' | 'delete' | null>(null);
	let failed = $state(false);

	async function clear() {
		await recorder.forget(account);
		onLeave();
	}

	onMount(async () => {
		const live = ['on', 'paused', 'trouble'].includes(recorder.state);
		// A browser that refuses its storage holds nothing of a recording.
		const waiting = await unsentOf(account).catch(() => []);
		if (live || waiting.length > 0) asking = true;
		else await clear().catch(onLeave);
	});

	async function send() {
		busy = 'send';
		failed = false;
		failed = (await recorder.leave(account)) > 0;
		if (!failed) return clear();
		busy = null;
	}
</script>

{#if asking}
	<div class="grid gap-4" data-unsent-leave>
		<p class="font-semibold text-ink">{t.leaveTitle}</p>
		<p class="text-body text-ink-2">{t.leaveBody}</p>
		{#if failed}<Notice tone="warn" role="alert">{t.leaveFailed}</Notice>{/if}
		<Button class="h-13 w-full rounded-lg" busy={busy === 'send'} onclick={send}>
			{t.leaveSend}
		</Button>
		<Button
			variant="destructive"
			class="h-13 w-full rounded-lg"
			busy={busy === 'delete'}
			onclick={() => {
				busy = 'delete';
				void clear();
			}}
		>
			{t.leaveDelete}
		</Button>
		<Button variant="ghost" class="w-full" disabled={busy !== null} onclick={() => history.back()}>
			{t.leaveCancel}
		</Button>
	</div>
{/if}
