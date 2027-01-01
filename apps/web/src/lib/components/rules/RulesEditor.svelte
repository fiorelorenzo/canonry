<script lang="ts">
	/**
	 * Writing a rules page, a new one or an edit (LOR-2092), in the writing room (LOR-2264): a
	 * title and the editor the entries use, without what belongs to canon. An edit carries the
	 * version it was opened at, and a page changed since is not written over until the GM says so.
	 * What is typed is kept in the browser until the page is saved.
	 */
	import { onMount, untrack } from 'svelte';
	import { tabTitle } from '#lib/tab-title.ts';
	import { enhance } from '$app/forms';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page as here } from '$app/state';
	import MarkdownEditor from '#lib/components/entry/MarkdownEditor.svelte';
	import WritingRoom from '#lib/components/entry/WritingRoom.svelte';
	import VersionDiff from '#lib/components/entry/VersionDiff.svelte';
	import {
		claimDraft,
		openTabs,
		readRules,
		rulesKey,
		tabId,
		whyNotSaved,
		writeStored
	} from '#lib/components/entry/writing-draft.ts';
	import { proseDiff } from '#lib/components/proposals/proseDiff.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { RulesFormResult } from './types.ts';

	let {
		heading,
		universeSlug,
		universeName,
		locale,
		page,
		cancelHref,
		form
	}: {
		heading: string;
		universeSlug: string;
		universeName: string;
		locale: Locale;
		/** The page being edited, or none for a new one. */
		page?: { id: string; title: string; body: string; version: string };
		cancelHref: string;
		form: RulesFormResult | null;
	} = $props();

	const all = $derived(messages(locale));
	const t = $derived(all.rules);
	const room = $derived(all.entry.room);

	const lines = (text: string) => text.replace(/\r\n?/g, '\n');
	// Read once: what was typed, and the version it was typed over, stay as they were whatever
	// is loaded again under this page.
	const opened = untrack(() => ({
		title: form?.title ?? page?.title ?? '',
		body: lines(form?.body ?? page?.body ?? ''),
		version: form?.version ?? page?.version ?? ''
	}));
	let title = $state(opened.title);
	let body = $state(opened.body);
	let version = $state(opened.version);
	let saving = $state(false);
	let trouble = $state<'signedOut' | 'notSaved' | null>(null);
	let formEl: HTMLFormElement | undefined = $state();
	let editor = $state<ReturnType<typeof MarkdownEditor> | null>(null);
	let kept = $state(false);
	let unkept = $state(false);
	/** The page opened with a draft already in it. */
	let restored = $state(false);
	/** The page as it is now, where it moved on from the one the text was written over. */
	let other = $state<{ title: string; body: string; version: string } | null>(
		untrack(() => form?.conflict ?? null)
	);
	$effect(() => {
		if (form?.conflict) other = form.conflict;
	});

	const dirty = $derived(title !== (page?.title ?? '') || body !== lines(page?.body ?? ''));
	let key = '';

	async function openDraft(): Promise<void> {
		const live = await openTabs();
		const base = rulesKey((here.data.user as { id: string }).id, universeSlug, page?.id ?? null);
		key = `${base}:${tabId()}`;
		const draft = claimDraft(localStorage, base, tabId(), readRules, live);
		if (draft && (draft.title !== title || lines(draft.body) !== body)) {
			({ title, body } = draft);
			version = draft.base;
			restored = true;
			if (page && draft.base !== page.version) {
				other = { title: page.title, body: page.body, version: page.version };
			}
		}
		kept = true;
	}
	onMount(() => void openDraft());
	$effect(() => {
		if (!kept) return;
		const draft = dirty ? { title, body, base: version } : null;
		unkept = !writeStored(localStorage, key, draft) && dirty;
	});

	function startOver(): void {
		title = page?.title ?? '';
		body = lines(page?.body ?? '');
		version = page?.version ?? '';
		other = null;
		restored = false;
	}

	function takeOther(): void {
		if (!other) return;
		({ title, version } = other);
		body = lines(other.body);
		other = null;
		editor?.focus();
	}

	// Only a browser that keeps no draft has anything to ask before leaving.
	beforeNavigate((navigation) => {
		if (saving || !unkept) return;
		if (navigation.willUnload || !confirm(room.noStorage)) navigation.cancel();
	});

	let cameFromApp = false;
	afterNavigate((navigation) => {
		cameFromApp = navigation.from !== null;
	});
	function leave(): void {
		if (cameFromApp) history.back();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the route resolved it
		else void goto(cancelHref);
	}

	// A page without a title cannot be saved.
	const untitled = $derived(title.trim() === '');
</script>

<svelte:head>
	<title>{tabTitle(heading, universeName)}</title>
</svelte:head>

<WritingRoom
	{locale}
	title={title.trim() || heading}
	{saving}
	saveDisabled={untitled || other !== null || Boolean(form?.gone)}
	onSave={() => formEl?.requestSubmit()}
	onLeave={leave}
>
	<div class="space-y-3 pt-2 empty:hidden">
		{#if trouble}
			<p class="text-meta font-medium text-danger" role="alert">
				{room[trouble]}
				{#if trouble === 'signedOut'}
					<InlineLink href={resolve('auth/sign-in')} target="_blank">{room.signIn}</InlineLink>
				{/if}
			</p>
		{/if}
		{#if unkept}
			<p class="text-meta font-medium text-warn" role="alert">{room.noStorage}</p>
		{/if}
		{#if form?.message}
			<Notice tone="danger" role="alert">{form.message}</Notice>
		{/if}
		{#if other}
			<section class="rounded-lg bg-panel-2 p-4" aria-labelledby="rules-elsewhere">
				<h2 id="rules-elsewhere" class="font-semibold text-ink" role="alert">{t.conflict}</h2>
				<p class="mt-1 mb-3 text-meta text-muted">{room.difference}</p>
				{#if other.title !== title}
					<p class="mb-2 font-semibold text-ink-2">{other.title}</p>
				{/if}
				<VersionDiff diff={proseDiff(lines(other.body), body)} {locale} />
				<div class="mt-3 flex flex-wrap gap-2">
					<Button
						type="submit"
						form="rules-page"
						name="over"
						value={other.version}
						disabled={untitled}
					>
						{t.saveOver}
					</Button>
					<Button type="button" variant="ghost" onclick={takeOther}>{room.takeSaved}</Button>
				</div>
			</section>
		{:else if restored}
			<p class="flex flex-wrap items-center gap-x-3 text-meta text-muted" role="status">
				{room.restored}
				<Button type="button" variant="link" size="sm" onclick={startOver}>
					{page ? room.useSaved : all.universe.index.newEntry.startEmpty}
				</Button>
			</p>
		{/if}
		{#if form?.gone}
			<Notice tone="warn" role="alert">
				<p class="font-semibold">{t.gone}</p>
				<Button
					type="submit"
					form="rules-page"
					formaction={resolve(`w/${universeSlug}/rules/new`)}
					variant="secondary"
					class="mt-2"
				>
					{t.saveAsNew}
				</Button>
			</Notice>
		{/if}
	</div>

	<form
		bind:this={formEl}
		id="rules-page"
		method="POST"
		use:enhance={({ cancel }) => {
			// One save at a time, whichever button asked: two would make two pages.
			if (saving) return cancel();
			saving = true;
			trouble = null;
			return async ({ result, update }) => {
				// An error page would take the room, and with it what was typed.
				if (result.type === 'error') trouble = await whyNotSaved();
				else {
					if (result.type === 'redirect') {
						kept = false;
						unkept = false;
						writeStored(localStorage, key, null);
					}
					await update({ reset: false });
				}
				saving = false;
			};
		}}
	>
		<input type="hidden" name="body" value={body} />
		<input type="hidden" name="version" value={version} />
		<!-- svelte-ignore a11y_autofocus -->
		<input
			class="-mx-3 mt-2 mb-2 block w-[calc(100%+1.5rem)] rounded-md bg-transparent px-3 py-1 font-display text-page-title text-ink placeholder:text-muted focus-visible:bg-panel-2 focus-visible:outline-none"
			name="title"
			aria-label={t.titleLabel}
			placeholder={t.titlePlaceholder}
			autocomplete="off"
			autofocus={!page}
			bind:value={title}
			onkeydown={(event) => {
				if (event.key !== 'Enter' || event.isComposing) return;
				event.preventDefault();
				editor?.focus();
			}}
		/>
	</form>

	<MarkdownEditor
		bind:this={editor}
		room
		bind:value={body}
		targets={[]}
		{locale}
		plain
		label={t.textLabel}
	/>
</WritingRoom>
