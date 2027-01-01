<script lang="ts">
	/**
	 * Writing a rules page, a new one or an edit (LOR-2092): a title and the Markdown editor the
	 * entries use, without what belongs to canon. An edit carries the version it was opened at,
	 * and a page changed since is not written over until the GM says so.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount, untrack } from 'svelte';
	import MarkdownEditor from '#lib/components/entry/MarkdownEditor.svelte';
	import RulesText from '#lib/components/rules/RulesText.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { formatShortcut, matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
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
		page?: { title: string; body: string; version: string };
		cancelHref: string;
		form: RulesFormResult | null;
	} = $props();

	const t = $derived(messages(locale).rules);

	// Read once: what was typed, and the version it was typed over, stay as they were whatever
	// is loaded again under this page. A refused save gives them back without scripting too.
	const opened = untrack(() => ({
		title: form?.title ?? page?.title ?? '',
		body: form?.body ?? page?.body ?? '',
		version: form?.version ?? page?.version ?? ''
	}));
	let title = $state(opened.title);
	let body = $state(opened.body);
	let saving = $state(false);
	/** The save got no answer from the page's action: an expired session, a refused request. */
	let failed = $state(false);
	let formEl: HTMLFormElement | undefined = $state();
	// A page without a title cannot be saved: the button waits for one, where a script can see
	// it typed.
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});
	const untitled = $derived(mounted && title.trim() === '');

	const unsaved = $derived(
		title !== (page?.title ?? '') || body !== (page?.body ?? '').replace(/\r\n?/g, '\n')
	);

	// Typed text is in this page and nowhere else until it is saved.
	beforeNavigate((navigation) => {
		if (saving || !unsaved) return;
		// Closing or reloading the tab takes the browser's own question.
		if (navigation.willUnload || !confirm(t.leaveAsk)) navigation.cancel();
	});

	const saveShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'save')!;

	function onKeydown(event: KeyboardEvent) {
		if (!matchesShortcut(event, saveShortcut)) return;
		event.preventDefault();
		if (!saving && !untitled) formEl?.requestSubmit();
	}
</script>

<svelte:window onkeydown={onKeydown} />

<svelte:head>
	<title>{tabTitle(heading, universeName)}</title>
</svelte:head>

<Page
	width="working"
	title={heading}
	crumbs={[
		{ label: universeName, href: resolve(`w/${universeSlug}`) },
		{ label: t.title, href: resolve(`w/${universeSlug}/rules`) }
	]}
>
	{#snippet actions()}
		<Button variant="ghost" href={cancelHref}>{t.cancel}</Button>
		<Button
			type="submit"
			form="rules-page"
			disabled={untitled}
			busy={saving}
			busyLabel={t.saving}
			hint={formatShortcut(saveShortcut)}
		>
			{t.save}
		</Button>
	{/snippet}

	{#if failed}
		<Notice tone="danger" class="mb-4" role="alert">{t.saveFailed}</Notice>
	{/if}
	{#if form?.message}
		<Notice tone="danger" class="mb-4" role="alert">{form.message}</Notice>
	{/if}
	{#if form?.conflict}
		<Notice tone="warn" class="mb-4" role="alert">
			<p class="font-semibold">{t.conflict}</p>
			<details class="mt-2">
				<summary class="min-h-11 cursor-pointer py-2.5">{t.conflictShow}</summary>
				<div class="rounded-lg bg-panel p-4">
					<p class="mb-3 font-semibold text-ink">{form.conflict.title}</p>
					<RulesText body={form.conflict.body} {locale} />
				</div>
			</details>
			<Button
				type="submit"
				form="rules-page"
				name="over"
				value={form.conflict.version}
				variant="secondary"
				class="mt-2"
			>
				{t.saveOver}
			</Button>
		</Notice>
	{/if}
	{#if form?.gone}
		<Notice tone="warn" class="mb-4" role="alert">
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

	<form
		bind:this={formEl}
		id="rules-page"
		method="POST"
		use:enhance={({ cancel }) => {
			// One save at a time, whichever button asked: two would make two pages.
			if (saving) return cancel();
			saving = true;
			failed = false;
			return async ({ result, update }) => {
				// An error would replace the editor, and with it what was typed.
				if (result.type === 'error') failed = true;
				else await update({ reset: false });
				saving = false;
			};
		}}
	>
		<input type="hidden" name="body" value={body} />
		<input type="hidden" name="version" value={opened.version} />
		<!-- svelte-ignore a11y_autofocus -->
		<input
			class="min-h-16 w-full rounded-lg border-[1.5px] border-edge bg-field px-4 font-display text-head text-ink placeholder:text-muted hover:border-ink-2"
			name="title"
			aria-label={t.titleLabel}
			placeholder={t.titlePlaceholder}
			autocomplete="off"
			autofocus={!page}
			bind:value={title}
		/>
	</form>

	<div class="mt-6">
		<MarkdownEditor bind:value={body} targets={[]} {locale} plain label={t.textLabel} />
	</div>
</Page>
