<script lang="ts">
	/** LOR-1263: a player answers whether they may be recorded. Plain, on a phone, no account. */
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { tabTitle } from '#lib/tab-title.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const words = $derived(data.words);

	let opener = $state<HTMLFormElement>();
	let linked = $state('');

	// A player's own link carries its receipt in the fragment: take it out of the address and post
	// it, so that the page remembers this answer.
	onMount(async () => {
		const receipt = new URLSearchParams(location.hash.slice(1)).get('k');
		if (!receipt) return;
		history.replaceState(history.state, '', location.pathname + location.search);
		linked = receipt;
		await tick();
		opener?.requestSubmit();
	});
</script>

<svelte:head>
	<title>{tabTitle(words.title)}</title>
</svelte:head>

<main class="mx-auto grid max-w-md gap-4 px-4 py-8 text-body text-ink">
	<h1 class="font-display text-head text-balance break-words">{words.title}</h1>
	<p>{words.what}</p>
	<p>{words.audio}</p>
	<p class="text-meta text-ink-2">
		{words.who}
		<InlineLink href={resolve('/privacy')} rel="noreferrer">{words.notice}</InlineLink>
	</p>

	{#if form?.message}
		<Notice tone="danger" role="alert">{form.message}</Notice>
	{/if}

	{#if data.recording}
		<Notice role="status">{words.recording}</Notice>
	{/if}

	{#each data.answers as answer (answer.receipt)}
		<section class="grid gap-2">
			{#if !answer.withdrawn}
				<p role="status">{answer.name}: {answer.agreed ? words.yes : words.no}</p>
			{/if}
			{#if answer.askAgain}
				<Notice tone="danger" role="alert">{words.again}</Notice>
			{/if}
			<p class="text-meta text-ink-2">
				{words.keep}
				<InlineLink href={answer.link} rel="noreferrer" class="break-all">{answer.link}</InlineLink>
			</p>
			{#if answer.agreed && !answer.withdrawn}
				<form method="post" action="?/withdraw" class="grid gap-2" use:enhance>
					<input type="hidden" name="k" value={answer.receipt} />
					<p>{words.withdraw.question}</p>
					<Button type="submit" name="request" value="remove_lines" variant="secondary">
						{words.withdraw.lines}
					</Button>
					<Button type="submit" name="request" value="delete_all" variant="secondary">
						{words.withdraw.all}
					</Button>
				</form>
			{/if}
		</section>
	{/each}

	{#if data.open}
		<p>{words.choice}</p>
		<form method="post" action="?/answer" class="grid gap-3" use:enhance>
			<input type="hidden" name="recipients" value={data.recipients} />
			<Label for="name">{words.name}</Label>
			<Input id="name" name="name" required maxlength={80} autocomplete="name" />
			<div class="grid gap-2">
				<Button type="submit" name="agreed" value="yes">{words.yes}</Button>
				<Button type="submit" name="agreed" value="no" variant="secondary">{words.no}</Button>
			</div>
		</form>
	{/if}

	<form bind:this={opener} method="post" action="?/open" use:enhance hidden>
		<input type="hidden" name="k" value={linked} />
	</form>
</main>
