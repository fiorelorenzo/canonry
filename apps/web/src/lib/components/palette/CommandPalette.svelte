<script lang="ts">
	/**
	 * Issue #149 (A3 = C, "one box that routes to the surface that fits"; G3 = B,
	 * cross-platform shortcuts). Mounted once by AppShell for every signed-in,
	 * non-public-wiki route, so mod+K opens it identically from a universe route or an
	 * account-mode route (#104's own lock-in). `paletteState` (palette-state.svelte.ts)
	 * is the open flag: any component - this one, the phone top bar's trigger icon -
	 * can flip it without AppShell threading a prop through every intermediate layer.
	 *
	 * Three result kinds, exactly A3 = C's decision: jump to an entry (server side
	 * name/alias search only, `palette-search/+server.ts` - never the fast/vector lane,
	 * out of scope for this issue), run an action (nav destinations, New entry, New
	 * universe, the settings panes - `actions.ts`), and a typed question - `question.ts`'s
	 * classifier decides whether that row shows, and the matching entity still renders
	 * underneath it, "in case a name was meant" (A3's own mock). Issue #531, W3 = B: the
	 * question row used to link straight to `/ask?q=...`, which answered it inline on
	 * that page (C8). That page stopped being a composer - the dock is where a GM asks
	 * now - so selecting the row sets `quickAskState.pendingQuestion` and closes this
	 * dialog instead; `LoremasterBar.svelte`'s own effect is what actually asks it. C8 still
	 * holds: the palette launches the flow, it just launches the bar rather than a
	 * page.
	 *
	 * Every row is a real `Command.LinkItem` (a real `<a href>`), not an `onSelect`-only
	 * click handler - the same mod/ctrl-click-opens-a-tab behaviour a GM expects from
	 * any link keeps working here, and Enter on the focused row works by the primitive
	 * calling the anchor's own `.click()`, not a hand-written navigation. Escape closes
	 * through bits-ui's own escape-layer (Dialog's default) and ↑/↓/Enter are Command's
	 * own roving selection - none of that is `lib/keys.ts` vocabulary, which is
	 * reserved for the chords that have to agree with a platform's modifier map
	 * (mod+K, mod+shift+A), not plain list navigation.
	 *
	 * mod+shift+A used to be handled here, sending the GM to the Ask route. `LoremasterBar.svelte`
	 * binds it since #285: it opens the bar, and so is not bound on the one surface where there
	 * is none (table mode).
	 */
	import Cost from '#lib/components/credits/Cost.svelte';
	import { page } from '$app/state';
	import { MAX_QUESTION_CHARS } from '#lib/bounds.ts';
	import { aliasLabel } from '#lib/aliasLabel.ts';
	import { resolve } from '$app/paths';
	import MessageCircleQuestionIcon from '@lucide/svelte/icons/message-circle-question-mark';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import * as Command from '#lib/components/ui/command/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { KeyHint, type KeyHintPair } from '#lib/components/ui/key-hint/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
	import type { EntitySearchHit } from '@canonry/db';
	import type { UniverseSummary } from '#lib/components/shell/types.ts';
	import { tick, untrack } from 'svelte';
	import { filterActions, paletteActions } from './actions';
	import {
		ASK_ROW,
		CREATE_ROW,
		actionRowValue,
		entryRowValue,
		rulesRowValue,
		selectedRow,
		typedRows,
		askRowPrice
	} from './rows';
	import { looksLikeQuestion } from './question';
	import { paletteState } from './palette-state.svelte';
	import { tableEntryPath, tableRulesPath } from '#lib/table-view.ts';
	import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
	import OnlyYou from '#lib/components/table/OnlyYou.svelte';
	import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';

	let {
		mode,
		universeSlug,
		universes,
		locale,
		canAsk = true,
		onTable = false
	}: {
		mode: 'universe' | 'account';
		universeSlug: string | null;
		universes: UniverseSummary[];
		locale: Locale;
		/** Whether this page has a Loremaster to take a question. */
		canAsk?: boolean;
		/** On the table screen, where a GM-only entry is marked (LOR-1795). */
		onTable?: boolean;
	} = $props();

	const t = $derived(messages(locale).shell.palette);
	const kinds = getKindCatalogue();
	// What asking costs in this world, from the universe's own layout.
	const askCredits = $derived(askRowPrice((page.data ?? {}) as Parameters<typeof askRowPrice>[0]));

	// T5 (round fifteen), issue #432: the dialog footer's own three pairs, in the shared
	// `KeyHint` shape rather than plain text with no `kbd` at all.
	const footerPairs = $derived<KeyHintPair[]>([
		{ key: '\u2191\u2193', label: t.footerMove },
		{ key: '\u21b5', label: t.footerOpen },
		{ key: 'Esc', label: t.footerClose }
	]);

	// Non-null: this id is an entry the shortcut vocabulary in keys.ts carries - see that
	// file's SHORTCUTS table.
	const paletteShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'palette')!;

	let entityHits = $state<EntitySearchHit[]>([]);
	let rulesHits = $state<{ id: string; title: string }[]>([]);
	let searching = $state(false);
	let requestSeq = 0;
	let query = $state('');

	const trimmedQuery = $derived(query.trim());
	const isQuestion = $derived(looksLikeQuestion(query));
	const actions = $derived(filterActions(paletteActions(mode, universeSlug, locale), query));
	/** As the list shows them: what does something, then where one goes. */
	const actionGroups = $derived(
		(['act', 'go'] as const).map((group) => ({
			group,
			rows: actions.filter((action) => action.group === group)
		}))
	);
	const filteredUniverses = $derived.by(() => {
		if (mode !== 'account') return [];
		const q = trimmedQuery.toLowerCase();
		if (!q) return universes;
		return universes.filter((universe) => universe.name.toLowerCase().includes(q));
	});

	async function runEntitySearch(slug: string, q: string, seq: number) {
		const response = await fetch(`/w/${slug}/palette-search?q=${encodeURIComponent(q)}`).catch(
			() => null
		);
		const body = response?.ok
			? ((await response.json()) as {
					hits: EntitySearchHit[];
					rules: { id: string; title: string }[];
				})
			: null;
		if (seq !== requestSeq) return; // a later keystroke's search is the one that counts
		searching = false;
		entityHits = body?.hits ?? [];
		rulesHits = body?.rules ?? [];
	}

	let debounceHandle: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const slug = universeSlug;
		const q = trimmedQuery;
		clearTimeout(debounceHandle);
		const seq = ++requestSeq;
		// Pending from the keystroke, not from the request: the rows of the words before are
		// gone at once, so nothing stale can be run while the new ones are on their way.
		entityHits = [];
		rulesHits = [];
		// A local, not `searching`: reading that back would run this again when the answer lands.
		const search = !!slug && q.length > 0;
		searching = search;
		if (!slug || !search) return;
		debounceHandle = setTimeout(() => runEntitySearch(slug, q, seq), 120);
	});

	const rows = $derived(
		typedRows({
			mode,
			query: trimmedQuery,
			isQuestion,
			pending: searching,
			canAsk
		})
	);

	/** The highlighted row. Set when the results change and left alone otherwise, so the
	 * arrows still move it. */
	let selection = $state('');
	$effect(() => {
		if (mode !== 'universe' || trimmedQuery === '') return;
		const next = selectedRow({
			rows,
			isQuestion,
			hits: entityHits,
			rules: rulesHits,
			actions: actionGroups.flatMap(({ rows: shown }) => shown)
		});
		// After the rows are in the list, which would otherwise keep what it had.
		void tick().then(() => untrack(() => (selection = next)));
	});

	// Reopening starts from a blank box rather than showing whatever the last search
	// left behind - the same reasoning by which `InstantSearch.svelte` drops a stale
	// request, extended here to a whole closed-then-reopened
	// session.
	$effect(() => {
		if (paletteState.open) return;
		query = '';
		selection = '';
		entityHits = [];
		rulesHits = [];
		searching = false;
		requestSeq += 1;
	});

	function closePalette() {
		paletteState.open = false;
	}

	/** Issue #531, W3 = B: hands the typed question to the Loremaster's bar rather than
	 * navigating, since the bar is what asks - see this file's own header comment. */
	function askElsewhere() {
		if (trimmedQuery.length === 0) return;
		quickAskState.pendingQuestion = trimmedQuery;
		closePalette();
	}

	function onWindowKeydown(event: KeyboardEvent) {
		if (matchesShortcut(event, paletteShortcut)) {
			event.preventDefault();
			paletteState.open = !paletteState.open;
		}
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#snippet input()}
	<Command.Input
		bind:value={query}
		maxlength={MAX_QUESTION_CHARS}
		placeholder={t.placeholder}
		trailing={closeControl}
	/>
{/snippet}

{#snippet closeControl()}
	<!-- Its own Enter: the list's root would otherwise cancel the button's click and run
	     the highlighted row instead. -->
	<Button
		variant="ghost"
		size="sm"
		onclick={closePalette}
		onkeydown={(event: KeyboardEvent) => event.key === 'Enter' && event.stopPropagation()}
		aria-label={t.closeLabel}
	>
		{t.close}
		<kbd class="rounded-xs bg-control px-1.5 font-mono text-meta text-ink-2">Esc</kbd>
	</Button>
{/snippet}

<!-- What the typed words can do: ask about them, or start an entry by that name. -->
{#snippet typed()}
	<Command.Group heading={t.typedHeading}>
		{#if rows.create}
			<Command.LinkItem
				value={CREATE_ROW}
				href={`${resolve(`w/${universeSlug}/entries/new`)}?name=${encodeURIComponent(trimmedQuery)}`}
				onSelect={closePalette}
			>
				<PlusIcon aria-hidden="true" />
				<span class="min-w-0 truncate">{t.createEntry} <b>{trimmedQuery}</b></span>
			</Command.LinkItem>
		{/if}
		{#if rows.ask}
			<Command.Item value={ASK_ROW} onSelect={askElsewhere}>
				<MessageCircleQuestionIcon aria-hidden="true" />
				<span class="min-w-0 truncate">
					{isQuestion ? t.askQuestion : t.askAbout} <b>{trimmedQuery}</b>
				</span>
				{#if askCredits !== undefined}
					<!-- The Loremaster asks with it, and a short balance is answered there. -->
					<Cost
						credits={askCredits}
						what={messages(locale).credits.paid.answer}
						gate={false}
						class="ml-auto text-meta font-normal text-muted"
					/>
				{/if}
			</Command.Item>
		{/if}
	</Command.Group>
{/snippet}

{#snippet results()}
	{#if mode === 'universe' && universeSlug}
		{#snippet entryRow(hit: EntitySearchHit)}
			<Command.LinkItem
				value={entryRowValue(hit.id)}
				href={resolve(
					onTable ? tableEntryPath(universeSlug!, hit.slug) : `w/${universeSlug}/e/${hit.slug}`
				)}
				onSelect={closePalette}
			>
				<KindSymbol kind={kinds().root(hit.type)} size="sm" />
				<span class="min-w-0 truncate font-semibold">{hit.name}</span>
				{#if onTable && hit.onlyYou}
					<OnlyYou {locale} />
				{/if}
				{#if hit.matchedAlias && !(onTable && hit.onlyYou)}
					<span class="shrink-0 text-meta text-muted">
						{t.akaHint(aliasLabel({ text: hit.matchedAlias, language: hit.matchedAliasLanguage }))}
					</span>
				{/if}
				<span class="ml-auto shrink-0 text-meta text-muted">
					{kinds().label(hit.type, messages(locale).universe.index.filters.typeLabel)}
				</span>
			</Command.LinkItem>
		{/snippet}

		{#snippet rulesGroup()}
			{#if rulesHits.length > 0}
				<Command.Group heading={t.rulesHeading}>
					{#each rulesHits as page (page.id)}
						<Command.LinkItem
							value={rulesRowValue(page.id)}
							href={resolve(
								onTable
									? tableRulesPath(universeSlug!, page.id)
									: `w/${universeSlug}/rules/${page.id}`
							)}
							onSelect={closePalette}
						>
							<ScrollTextIcon aria-hidden="true" />
							<span class="min-w-0 truncate font-semibold">{page.title}</span>
							{#if onTable}
								<OnlyYou {locale} />
							{/if}
						</Command.LinkItem>
					{/each}
				</Command.Group>
			{/if}
		{/snippet}

		{#if isQuestion && rows.ask}
			{@render typed()}
		{/if}

		{#if trimmedQuery.length > 0}
			<Command.Group heading={t.entriesHeading}>
				{#if searching}
					<Command.Loading>{t.loadingMessage}</Command.Loading>
				{:else if entityHits.length === 0}
					<p class="px-2 py-3 text-body text-muted">{t.noEntryMatches(trimmedQuery)}</p>
				{:else}
					{#each entityHits as hit (hit.id)}
						{@render entryRow(hit)}
					{/each}
				{/if}
			</Command.Group>
			{@render rulesGroup()}
		{/if}

		{#if !isQuestion && (rows.create || rows.ask)}
			{@render typed()}
		{/if}
	{/if}

	{#if mode === 'account'}
		<Command.Group heading={t.universesHeading}>
			{#if filteredUniverses.length === 0}
				<p class="px-2 py-3 text-body text-muted">{t.noUniverseMatches(trimmedQuery)}</p>
			{:else}
				{#each filteredUniverses as universe (universe.id)}
					<Command.LinkItem href={resolve(`w/${universe.slug}`)} onSelect={closePalette}>
						<span class="min-w-0 truncate">{universe.name}</span>
					</Command.LinkItem>
				{/each}
			{/if}
		</Command.Group>
	{/if}

	{#each actionGroups as { group, rows: shown } (group)}
		{#if shown.length > 0}
			<Command.Group heading={group === 'act' ? t.actionsHeading : t.goHeading}>
				{#each shown as action (action.id)}
					<Command.LinkItem
						value={actionRowValue(action.id)}
						href={action.href}
						onSelect={closePalette}
					>
						<action.icon aria-hidden="true" />
						<span class="min-w-0 truncate">{action.label}</span>
					</Command.LinkItem>
				{/each}
			</Command.Group>
		{/if}
	{/each}

	<Command.Empty>{t.emptyMessage}</Command.Empty>
{/snippet}

<Command.Dialog
	bind:open={paletteState.open}
	bind:value={selection}
	title={t.dialogTitle}
	description={t.dialogDescription}
	closeLabel={t.closeLabel}
	shouldFilter={false}
>
	{@render input()}
	<Command.List>
		{@render results()}
	</Command.List>
	<!-- T5 (round fifteen), issue #432: the shared `KeyHint` shape, and its own
	     hidden-below-`sm` default now applies here too - a phone reached this
	     dialog through `PhoneNav`'s search icon and has no arrow keys either. -->
	<KeyHint pairs={footerPairs} class="border-t border-line bg-panel-2 px-3 py-1.5" />
</Command.Dialog>
