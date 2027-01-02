<script lang="ts">
	/**
	 * `/w/[universe]/entries/new` (LOR-1597, LOR-2264): name and text first, in the writing room,
	 * and the kind under the name, proposed from what was written and confirmed by the GM.
	 *
	 * Two signals, neither of which spends anything: a reading that already asked about this
	 * name (the Loremaster's, so amber and dashed, with its sentence), and failing that a
	 * kind's own word in the name or the first sentences (a rule's, so dotted, with its
	 * sentence). With neither, nothing is picked for the GM.
	 *
	 * A name an entry already goes by saves nothing and offers that entry. What was typed is kept
	 * in the browser until the entry is made, and offered again once.
	 */
	import { toast } from '#lib/components/ui/toast/index.ts';
	import { onMount, tick } from 'svelte';
	import { tabTitle } from '#lib/tab-title.ts';
	import { enhance } from '$app/forms';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import RoomNamesMenu from '#lib/components/entry/RoomNamesMenu.svelte';
	import MarkdownEditor from '#lib/components/entry/MarkdownEditor.svelte';
	import WritingRoom from '#lib/components/entry/WritingRoom.svelte';
	import {
		draftsUnder,
		moveDraft,
		newEntryKey,
		openTabs,
		readNewEntry,
		tabId,
		whyNotSaved,
		writeStored,
		type Kept,
		type NewEntryDraft
	} from '#lib/components/entry/writing-draft.ts';
	import { fetchEntryNames } from '#lib/entry-names.ts';
	import type { KindedTarget } from '#lib/markdown.ts';
	import { kindFromWriting } from '#lib/components/entries/kind-signal.ts';
	import { newEntryName } from './name.ts';
	import { mayRequestSave } from './may-save.ts';
	import type { PageProps } from './$types';

	interface Check {
		name: string;
		existing: { name: string; slug: string } | null;
		draft: { kind: string; quote: string; entryName: string } | null;
	}

	let { data, form }: PageProps = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.universe.index.newEntry);
	const room = $derived(all.entry.room);
	const filtersT = $derived(all.universe.index.filters);
	const kinds = getKindCatalogue();

	// svelte-ignore state_referenced_locally
	let name = $state(data.initialName);
	let body = $state('');
	/** The kind the GM confirmed or picked, or the link asked for: the only one posted. */
	// svelte-ignore state_referenced_locally
	let chosen = $state<string | null>(data.initialKind);
	// A kind the link asked for stays on offer beside the browsable ones.
	const offered = $derived.by(() => {
		const browsable = kinds().browsable();
		const asked = kinds().views.find((view) => view.key === data.initialKind);
		return asked && !browsable.includes(asked) ? [...browsable, asked] : browsable;
	});
	let picking = $state(false);
	let check = $state<Check | null>(null);
	let saving = $state(false);
	let trouble = $state<'signedOut' | 'notSaved' | null>(null);
	let formEl: HTMLFormElement | undefined = $state();
	let editor = $state<ReturnType<typeof MarkdownEditor> | null>(null);
	let linking = $state(true);
	let ambiguous = $state(false);
	let targets = $state.raw<KindedTarget[] | null>(null);

	const typed = $derived(newEntryName(name));
	const dirty = $derived(typed !== newEntryName(data.initialName) || body.trim() !== '');

	// ------------------------------------------------------------------ the draft

	/** A world keeps as many unfinished entries as were left: each is written under its own key. */
	let base = '';
	let key = '';
	const newKey = () => `${base}:${tabId()}.${Math.random().toString(36).slice(2, 8)}`;
	/** The other unfinished entries of this world, the latest first. One being written in another
	 * tab is that tab's. */
	let others = $state.raw<Kept<NewEntryDraft>[]>([]);
	const drafts = async () =>
		draftsUnder(localStorage, base, readNewEntry, await openTabs(), tabId());
	const listOthers = async () => {
		const found = await drafts();
		others = found.filter((kept) => kept.key !== key);
	};
	/** The page opened with a draft already in it. */
	let restored = $state(false);
	let kept = $state(false);
	let unkept = $state(false);

	/** Goes on with a kept text, under a key of this page's own. */
	function take(other: Kept<NewEntryDraft>): void {
		key = newKey();
		moveDraft(localStorage, other.key, key);
		({ name, body, kind: chosen } = other.draft);
		restored = true;
	}

	async function open(): Promise<void> {
		const left = await drafts();
		// Under the name the link asked for, else this tab's last one, else the latest.
		const found = data.initialName
			? left.find(({ draft }) => newEntryName(draft.name) === data.initialName)
			: (left.find((each) => each.key.startsWith(`${base}:${tabId()}.`)) ?? left[0]);
		if (found) take(found);
		else key = newKey();
		kept = true;
		await listOthers();
	}
	onMount(() => {
		base = newEntryKey((page.data.user as { id: string }).id, data.current.id);
		void open();
		void fetchEntryNames(data.current.slug).then((read) => (targets = read));
	});
	$effect(() => {
		if (!kept) return;
		const draft = dirty ? { name, body, kind: chosen } : null;
		unkept = !writeStored(localStorage, key, draft) && dirty;
	});

	function resume(other: Kept<NewEntryDraft>): void {
		take(other);
		void listOthers();
		editor?.focus();
	}

	function drop(other: Kept<NewEntryDraft>): void {
		writeStored(localStorage, other.key, null);
		void listOthers();
	}

	/** What is written stays, and is offered among the others. */
	function startEmpty(): void {
		key = newKey();
		name = data.initialName;
		body = '';
		chosen = data.initialKind;
		restored = false;
		void listOthers();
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
		if (dirty && !unkept) toast(room.kept);
		if (cameFromApp) history.back();
		else void goto(resolve(`w/${data.current.slug}/entries`));
	}

	// ------------------------------------------------------------------ the kind

	$effect(() => {
		const asked = typed;
		if (!asked) return;
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			const url = `${resolve(`w/${data.current.slug}/entries/new/check`)}?name=${encodeURIComponent(asked)}`;
			// A failed check costs only the early warning: saving checks the name again.
			const response = await fetch(url, { signal: controller.signal }).catch(() => null);
			if (response?.ok) check = { name: asked, ...(await response.json()) };
		}, 200);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});

	// Only an answer about the name as it stands counts.
	const answer = $derived(check?.name === typed ? check : null);
	// What a refused save named, until the name is changed.
	const refused = $derived(
		form && 'existing' in form ? (form.existing as Check['existing']) : null
	);
	const existing = $derived(
		answer?.existing ?? (refused?.name.toLowerCase() === typed.toLowerCase() ? refused : null)
	);
	const reading = $derived(
		answer?.draft && kinds().isBrowsable(answer.draft.kind) ? answer.draft : null
	);
	const proposal = $derived(
		reading
			? {
					kind: reading.kind,
					quote: reading.quote,
					source: t.fromReading(reading.entryName),
					byModel: true
				}
			: (() => {
					const signal = kindFromWriting(typed, body, kinds());
					return signal
						? {
								kind: signal.kind,
								quote: signal.quote,
								source: signal.from === 'name' ? t.fromName : t.fromText,
								byModel: false
							}
						: null;
				})()
	);

	const kindLabel = (key: string) => kinds().labelWithParent(key, filtersT.typeLabel);
	const blocked = $derived(!typed ? t.needsName : !chosen ? t.needsKind : null);
	const saveState = $derived({
		blocked: blocked !== null,
		existing: Boolean(existing),
		saving
	});
	// The one line that says the kind, which is all a screen reader is told as the GM types.
	const kindLine = $derived(
		chosen ? t.chosen(kindLabel(chosen)) : proposal ? t.looksLike(kindLabel(proposal.kind)) : ''
	);

	const offeredHref = $derived(
		existing ? resolve(`w/${data.current.slug}/e/${existing.slug}`) : null
	);

	function save(): void {
		if (mayRequestSave(saveState)) formEl?.requestSubmit();
		// What is missing is said under the name, which a long text has scrolled away.
		else formEl?.scrollIntoView({ block: 'nearest' });
	}

	function choose(kind: string) {
		chosen = kind;
		picking = false;
		// The press that chose may have gone with the picker: writing goes on in the text.
		void tick().then(() => editor?.focus());
	}

	/** The name takes as many lines as it needs. */
	const grow = (node: HTMLTextAreaElement) => {
		void name;
		node.style.height = 'auto';
		node.style.height = `${node.scrollHeight}px`;
	};
</script>

<svelte:head>
	<title>{tabTitle(all.universe.index.newEntryAction, data.current.name)}</title>
</svelte:head>

{#snippet picker()}
	<div class="flex flex-wrap gap-2" role="group" aria-label={t.kindHeading}>
		{#each offered as kind (kind.key)}
			<Chip
				selected={chosen === kind.key}
				aria-pressed={chosen === kind.key}
				onclick={() => choose(kind.key)}
			>
				{#snippet leading()}
					<KindSymbol kind={kind.rootKey} size="sm" />
				{/snippet}
				{kindLabel(kind.key)}
			</Chip>
		{/each}
	</div>
{/snippet}

{#snippet evidence()}
	{#if proposal}
		<EvidenceQuote quote={proposal.quote}>{proposal.source}</EvidenceQuote>
		<div class="flex flex-wrap gap-2">
			<Button size="sm" onclick={() => choose(proposal.kind)}>
				{t.confirm(kindLabel(proposal.kind))}
			</Button>
			<Button size="sm" variant="ghost" onclick={() => (picking = true)}>{t.pickAnother}</Button>
		</div>
		{#if picking}
			{@render picker()}
		{/if}
	{/if}
{/snippet}

<WritingRoom
	locale={data.locale}
	title={typed || all.universe.index.newEntryAction}
	{saving}
	saveDisabled={blocked !== null || Boolean(existing)}
	onSave={save}
	onLeave={leave}
	players={{ universeSlug: data.current.slug, body, targets: [] }}
>
	{#snippet menu()}
		<RoomNamesMenu
			locale={data.locale}
			{linking}
			{ambiguous}
			onLinking={(on) => editor?.setLinking(on)}
		/>
	{/snippet}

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
		{#each others.slice(0, 3) as other (other.key)}
			<p class="flex flex-wrap items-center gap-x-3 text-meta text-muted" role="status">
				{t.earlier(other.draft.name)}
				<Button variant="link" size="sm" onclick={() => resume(other)}>
					{all.entry.page.resume}
				</Button>
				<Button variant="link" size="sm" onclick={() => drop(other)}>
					{all.entry.page.discard}
				</Button>
			</p>
		{/each}
		{#if restored}
			<p class="flex flex-wrap items-center gap-x-3 text-meta text-muted" role="status">
				{room.restored}
				<Button variant="link" size="sm" onclick={startEmpty}>{t.startEmpty}</Button>
			</p>
		{/if}
	</div>

	<form
		bind:this={formEl}
		id="new-entry"
		method="POST"
		use:enhance={() => {
			saving = true;
			trouble = null;
			return async ({ result, update }) => {
				// An error page would take the room, and with it the place in the text.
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
		<input type="hidden" name="type" value={chosen ?? ''} />
		<!-- The page is for typing a new entry, so the name takes the caret. -->
		<!-- svelte-ignore a11y_autofocus -->
		<textarea
			{@attach grow}
			class="-mx-3 mt-2 block w-[calc(100%+1.5rem)] resize-none overflow-hidden rounded-md bg-transparent px-3 py-1 font-display text-page-title text-balance text-ink placeholder:text-muted focus-visible:bg-panel-2 focus-visible:outline-none"
			name="name"
			rows="1"
			aria-label={t.nameLabel}
			placeholder={t.namePlaceholder}
			autocomplete="off"
			autofocus
			bind:value={name}
			onkeydown={(event) => {
				if (event.key !== 'Enter' || event.isComposing) return;
				event.preventDefault();
				editor?.focus();
			}}></textarea>
	</form>

	{#if existing}
		<Notice tone="warn" class="mt-3" role="status">
			<p class="font-semibold">{t.exists(existing.name)}</p>
			<p class="text-meta">{t.existsHint}</p>
			<Button size="sm" variant="secondary" class="mt-2" href={offeredHref}>
				{t.openExisting(existing.name)}
			</Button>
		</Notice>
	{:else if form?.message}
		<Notice tone="danger" class="mt-3" role="alert">{form.message}</Notice>
	{/if}

	<section class="mt-2 mb-4 grid gap-3" aria-label={t.kindHeading}>
		<div class="flex flex-wrap items-center gap-2 empty:hidden">
			{#if chosen}
				<KindSymbol kind={kinds().root(chosen)} />
			{/if}
			<p class="font-semibold empty:hidden" aria-live="polite">{kindLine}</p>
			{#if chosen}
				<Button size="sm" variant="ghost" onclick={() => (picking = !picking)}>
					{t.change}
				</Button>
			{/if}
		</div>
		{#if chosen}
			{#if picking}
				{@render picker()}
			{/if}
		{:else if proposal?.byModel}
			<ProposalFrame decided={false} class="grid gap-3">
				{@render evidence()}
			</ProposalFrame>
		{:else if proposal}
			<!-- RD3: dotted is what a rule derived. -->
			<div class="grid gap-3 rounded-lg border-[1.5px] border-dotted border-ink-2 p-4">
				{@render evidence()}
			</div>
		{:else}
			{@render picker()}
		{/if}
		{#if blocked}
			<p class="text-meta text-muted">{blocked}</p>
		{/if}
		{#if reading}
			<p class="text-meta text-muted">{t.draftPending}</p>
		{/if}
	</section>

	<MarkdownEditor
		bind:this={editor}
		room
		bind:linking
		bind:ambiguous
		bind:value={body}
		targets={targets ?? data.mentionTargets}
		namesLoading={targets === null}
		locale={data.locale}
		label={room.label(typed || all.universe.index.newEntryAction)}
	/>
	<p class="mt-2 text-meta text-muted">{t.playersNote}</p>
</WritingRoom>
