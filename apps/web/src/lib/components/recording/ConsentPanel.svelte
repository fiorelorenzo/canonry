<!--
	LOR-2284: who agrees to be recorded. Everyone scans the code and answers on their own phone;
	who has none is added by hand, said aloud. The answers are read again every two seconds.
	A no stops the recording with plain words.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import CheckIcon from '@lucide/svelte/icons/check';
	import XIcon from '@lucide/svelte/icons/x';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { Api, Status } from './api.ts';
	import Qr from './Qr.svelte';

	let {
		api,
		world,
		recordingId,
		locale,
		how,
		onStatus,
		onGiveUp
	}: {
		api: Api;
		world: string;
		recordingId: string;
		locale: Locale;
		/** `gm_attests` for a file recorded elsewhere: no code to scan. */
		how: 'said_aloud' | 'gm_attests';
		onStatus?: (status: Status) => void;
		onGiveUp: () => void;
	} = $props();

	const t = $derived(messages(locale).recording.sheet);

	let status = $state<Status | null>(null);
	let name = $state('');
	let busy = $state(false);
	let failed = $state(false);

	const link = $derived(status ? `${location.origin}/c/${status.consentCode}` : '');
	const answers = $derived(status?.consent.answers.filter((one) => !one.withdrawnAt) ?? []);
	const refused = $derived(answers.filter((one) => !one.agreed));

	async function read() {
		try {
			status = await api.status(world, recordingId);
			onStatus?.(status);
		} catch {
			// The network, which the next reading tries again.
		}
	}

	async function act(action: string, body: Record<string, unknown>) {
		busy = true;
		failed = false;
		try {
			await api.act(world, recordingId, action, body);
			await read();
		} catch {
			failed = true;
		} finally {
			busy = false;
		}
	}

	async function add(agreed: boolean) {
		if (!name.trim()) return;
		await act('consent', { name, agreed, how, language: locale });
		if (!failed) name = '';
	}

	async function copy() {
		await navigator.clipboard.writeText(link);
		toast(t.copied);
	}

	onMount(() => {
		void read();
		const timer = setInterval(() => void read(), 2000);
		return () => clearInterval(timer);
	});
</script>

<div class="grid gap-4">
	{#if how === 'said_aloud' && status}
		<div class="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
			<Qr value={link} label={t.qr} class="size-36 shrink-0" />
			<div class="grid min-w-0 gap-2">
				<p class="text-body text-ink">{t.scan}</p>
				<p class="text-meta break-all text-ink-2 select-all">{link}</p>
				<Button variant="secondary" size="sm" class="justify-self-start" onclick={copy}>
					<CopyIcon />{t.copyLink}
				</Button>
			</div>
		</div>
		<div class="rounded-surface bg-paper p-4">
			<p class="text-meta font-semibold text-ink-2">{t.aloud}</p>
			<p class="mt-1 font-serif text-body text-ink">{status.wording.words.saidAloud.gm}</p>
		</div>
	{/if}

	<ul class="grid gap-x-4 gap-y-1 sm:grid-cols-2" aria-live="polite">
		{#each answers as answer (answer.id)}
			<li class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
				<span
					class={[
						'grid size-8 shrink-0 place-items-center rounded-full',
						answer.agreed ? 'bg-ok-bg text-ok' : 'bg-danger-bg text-danger'
					]}
					aria-hidden="true"
				>
					{#if answer.agreed}<CheckIcon class="size-4" />{:else}<XIcon class="size-4" />{/if}
				</span>
				<span class="min-w-0 flex-1 font-semibold break-words text-ink">{answer.name}</span>
				<span class="text-meta text-ink-2">
					{answer.askAgain ? t.askAgain : answer.agreed ? t.yes : t.no}
				</span>
				{#if answer.askAgain}
					<Button
						variant="secondary"
						size="sm"
						disabled={busy}
						onclick={() =>
							act('consent', {
								name: answer.name,
								agreed: true,
								how,
								language: locale,
								consentId: answer.id
							})}
					>
						{t.saidYes}
					</Button>
				{/if}
			</li>
		{:else}
			<li class="text-meta text-ink-2 sm:col-span-2">{t.nobody}</li>
		{/each}
	</ul>

	{#each refused as answer (answer.id)}
		<Notice tone="danger" role="alert">
			<p class="font-semibold">{t.refused(answer.name)}</p>
			<div class="mt-2 flex flex-wrap gap-2">
				<Button
					variant="secondary"
					size="sm"
					disabled={busy}
					onclick={() => act('refusal-removed', { consentId: answer.id })}
				>
					{t.removeAnswer}
				</Button>
				<Button variant="ghost" size="sm" disabled={busy} onclick={onGiveUp}>{t.giveUp}</Button>
			</div>
		</Notice>
	{/each}

	<form
		class="grid gap-2"
		onsubmit={(event) => {
			event.preventDefault();
			void add(true);
		}}
	>
		<Label for="consent-name">{how === 'gm_attests' ? t.speaker : t.noPhone}</Label>
		<div class="flex flex-wrap gap-2">
			<Input
				id="consent-name"
				class="min-w-40 flex-1"
				maxlength={80}
				placeholder={t.name}
				autocomplete="off"
				bind:value={name}
			/>
			<Button type="submit" variant="secondary" disabled={busy || !name.trim()}>
				{t.saidYes}
			</Button>
			<Button
				type="button"
				variant="ghost"
				disabled={busy || !name.trim()}
				onclick={() => add(false)}
			>
				{t.saidNo}
			</Button>
		</div>
	</form>
	{#if failed}
		<Notice tone="danger" role="alert">{messages(locale).recording.failed}</Notice>
	{/if}
</div>
