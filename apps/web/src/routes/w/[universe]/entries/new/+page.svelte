<script lang="ts">
	/**
	 * `/w/[universe]/entries/new` (LOR-1597): name and text first, on one page, and the kind
	 * after them, proposed from what was written and confirmed by the GM.
	 *
	 * Two signals, neither of which spends anything: a reading that already asked about this
	 * name (the Loremaster's, so amber and dashed, with its sentence), and failing that a
	 * kind's own word in the name or the first sentences (a rule's, so dotted, with its
	 * sentence). With neither, nothing is picked for the GM.
	 *
	 * A name an entry already goes by saves nothing and offers that entry. What was typed
	 * comes back with the page (`snapshot`).
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { formatShortcut, isDismissKey, matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import MarkdownEditor from '#lib/components/entry/MarkdownEditor.svelte';
	import { kindFromWriting } from '#lib/components/entries/kind-signal.ts';
	import { newEntryName } from './name.ts';
	import { mayRequestSave } from './may-save.ts';
	import { mayLeave } from './may-leave.ts';
	import type { PageProps, Snapshot } from './$types';

	interface Check {
		name: string;
		existing: { name: string; slug: string } | null;
		draft: { kind: string; quote: string; entryName: string } | null;
	}

	let { data, form }: PageProps = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.universe.index.newEntry);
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
	let formEl: HTMLFormElement | undefined = $state();

	export const snapshot: Snapshot<{ name: string; body: string; chosen: string | null }> = {
		capture: () => ({ name, body, chosen }),
		restore: (saved) => ({ name, body, chosen } = saved)
	};

	const typed = $derived(newEntryName(name));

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

	const saveShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'save')!;

	function onKeydown(event: KeyboardEvent) {
		if (picking && chosen && isDismissKey(event)) picking = false;
		if (!matchesShortcut(event, saveShortcut)) return;
		event.preventDefault();
		if (mayRequestSave(saveState)) formEl?.requestSubmit();
	}

	// Typed text is in this page and nowhere else until it is saved.
	const offeredHref = $derived(
		existing ? resolve(`w/${data.current.slug}/e/${existing.slug}`) : null
	);
	beforeNavigate((navigation) => {
		const free = mayLeave({
			unsaved: typed !== newEntryName(data.initialName) || body.trim() !== '',
			saving,
			willUnload: navigation.willUnload,
			to: navigation.to?.url.pathname ?? null,
			offered: offeredHref
		});
		// Closing or reloading the tab takes the browser's own question.
		if (!free && (navigation.willUnload || !confirm(t.leaveAsk))) navigation.cancel();
	});

	function choose(kind: string) {
		chosen = kind;
		picking = false;
	}
</script>

<svelte:window onkeydown={onKeydown} />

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

<Page width="working" title={all.universe.index.newEntryAction}>
	{#snippet actions()}
		<Button variant="ghost" href={resolve(`w/${data.current.slug}/entries`)}>{t.cancel}</Button>
		<Button
			type="submit"
			form="new-entry"
			disabled={blocked !== null || Boolean(existing)}
			busy={saving}
			busyLabel={t.saving}
			hint={formatShortcut(saveShortcut)}
		>
			{t.save}
		</Button>
	{/snippet}

	<form
		bind:this={formEl}
		id="new-entry"
		method="POST"
		use:enhance={() => {
			saving = true;
			return async ({ update }) => {
				await update({ reset: false });
				saving = false;
			};
		}}
	>
		<input type="hidden" name="body" value={body} />
		<input type="hidden" name="type" value={chosen ?? ''} />
		<!-- The page is for typing a new entry, so the name takes the caret. -->
		<!-- svelte-ignore a11y_autofocus -->
		<input
			class="w-full border-0 border-b-2 border-line-2 bg-transparent pb-2 font-display text-page-title text-ink placeholder:text-muted focus:border-ink"
			name="name"
			aria-label={t.nameLabel}
			placeholder={t.namePlaceholder}
			autocomplete="off"
			autofocus
			bind:value={name}
		/>
	</form>

	{#if existing}
		<Notice tone="warn" class="mt-4" role="status">
			<p class="font-semibold">{t.exists(existing.name)}</p>
			<p class="text-meta">{t.existsHint}</p>
			<Button size="sm" variant="secondary" class="mt-2" href={offeredHref}>
				{t.openExisting(existing.name)}
			</Button>
		</Notice>
	{:else if form?.message}
		<Notice tone="danger" class="mt-4" role="alert">{form.message}</Notice>
	{/if}

	<div class="mt-6 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
		<div class="min-w-0">
			<p class="sr-only">{t.textLabel}</p>
			<MarkdownEditor bind:value={body} targets={data.mentionTargets} locale={data.locale} />
		</div>

		<section class="grid gap-3">
			<h2 class="text-meta font-semibold text-muted">{t.kindHeading}</h2>
			<div class="flex flex-wrap items-center gap-2">
				{#if chosen}
					<KindSymbol kind={kinds().root(chosen)} />
				{/if}
				<p class="font-semibold" aria-live="polite">{kindLine}</p>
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
				<p class="text-meta text-muted">{t.noSignal}</p>
				{@render picker()}
			{/if}
			{#if blocked}
				<p class="text-meta text-muted">{blocked}</p>
			{/if}
			{#if reading}
				<p class="text-meta text-muted">{t.draftPending}</p>
			{/if}
			<p class="text-meta text-muted">{t.playersNote}</p>
		</section>
	</div>
</Page>
