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
	 * dialog instead; `LoremasterPane.svelte`'s own effect is what actually asks it. C8 still
	 * holds: the palette launches the flow, it just launches the panel rather than a
	 * page.
	 *
	 * Issue #285 (decision O3) grows the second placement this component was always
	 * going to need: `placement="docked"` renders the same `Command.Root` and the same
	 * `Command.Input` inline, with no dialog around it, which is what the floating
	 * Loremaster panel mounts. One input implementation in two positions rather than a
	 * second composer beside this one. Seven differences, all of them because a docked
	 * copilot composer is not a command runner:
	 *
	 * - No ask row, and Enter always sends (#416, S11, reversing #285's own first cut).
	 *   `onDockedKeydown` intercepts Enter unconditionally now rather than only when the
	 *   entry list is empty, because a composer whose Enter key sometimes selects a link
	 *   instead of sending the question is not a composer.
	 * - No empty-entry state, and entries render only when there is at least one match
	 *   (#416, S11): "no entries match that sentence" was never true of a question,
	 *   because a question was never a name. The chrome changes with it: no leading
	 *   search icon, a trailing send button, and, since issue #435 (T8, round fifteen,
	 *   repeals the rest of S11's "own paper and line colours"), no border and no
	 *   background of its own either - the panel around this owns one `border-t`
	 *   separating the whole band from the conversation above it, and the input sits
	 *   transparent on the panel's own paper rather than in a second box drawn inside
	 *   the first one. `has-[[data-slot=input-group-control]:focus-visible]:ring-3` is
	 *   untouched by the override below, so a transparent input still gets a visible
	 *   focus ring on the band itself rather than nothing.
	 * - It calls `onAsk` instead of linking to the route, because O3's whole point is
	 *   that the answer arrives without leaving the page. Entry rows stay real links;
	 *   `onNavigate` is the caller's own choice, and the Loremaster pane does not pass it (R5), so a
	 *   row navigates like any other link and the panel stays open behind it.
	 * - Actions, the account-mode universe list and the keyboard footer stay out. mod+K
	 *   is still the command runner; the panel has its own two exits.
	 * - `query` is a bindable prop rather than pure internal state (#381, R6), and stays
	 *   that way after #413 stopped a suggestion chip writing it: the Loremaster pane still needs to
	 *   clear the box once a turn it started has actually been asked, and only the caller
	 *   knows when that is. Unbound, as the dialog placement leaves it, it behaves
	 *   exactly like the local `$state` it replaced.
	 * - Results render above the input, not below (#381, R6): the panel now pins this
	 *   composer to its own bottom edge, so a dropdown opening downward would have
	 *   nowhere to go.
	 * - Round eighteen (issue #531, W3 = B): the box itself grows with a long question
	 *   up to a sane cap (`command-input.svelte`'s own `growing` prop), a `Textarea`
	 *   in place of the dialog placement's single-line `Input` - the composer stays
	 *   the one place a GM types a question, so a long one has to fit somewhere.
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
	 * mod+shift+A used to be handled here, sending the GM to the Ask route. It moved to
	 * `LoremasterPane.svelte` with #285: the pill prints that chord, so the chord has to open
	 * the pill, and binding it in the component that draws it means it is simply not
	 * bound on the one surface where the pill hides (table mode) rather than opening a
	 * panel nobody can see.
	 */
	import Cost from '#lib/components/credits/Cost.svelte';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';
	import { MAX_QUESTION_CHARS } from '#lib/bounds.ts';
	import { aliasLabel } from '#lib/aliasLabel.ts';
	import { resolve } from '$app/paths';
	import MessageCircleQuestionIcon from '@lucide/svelte/icons/message-circle-question-mark';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SendIcon from '@lucide/svelte/icons/send';
	import * as Command from '#lib/components/ui/command/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { KeyHint, type KeyHintPair } from '#lib/components/ui/key-hint/index.ts';
	import * as InputGroup from '#lib/components/ui/input-group/index.ts';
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
		placement = 'dialog',
		query = $bindable(''),
		onAsk,
		sendMark,
		onNavigate,
		placeholder,
		autofocus = true,
		canAsk = true,
		onTable = false

		/** 'dialog' (default): A3's own overlay, opened by mod+K. 'docked': #285's
		 * floating panel, which mounts this same input inline. */
		/** Docked only, bindable: the panel that mounts this clears the box once the
		 * question it holds has actually been asked (`ask()` below reads `query`,
		 * the pane's own `ask()` then empties it) - the one thing plain internal state
		 * could not do. #413 stopped a suggestion chip being what writes it; the
		 * composer's own Enter and send control are what write it now, exactly as
		 * before. Unbound (the dialog placement) it behaves exactly as the local
		 * `$state` it replaces. */
		/** Docked only: the panel answers in place instead of routing. */
		/** Docked only: a row navigated away, so whatever mounted this can close. */
	}: {
		mode: 'universe' | 'account';
		universeSlug: string | null;
		universes: UniverseSummary[];
		locale: Locale;
		placement?: 'dialog' | 'docked';
		query?: string;
		onAsk?: (question: string) => void;
		/** Docked only: what the send button carries, such as what asking costs. */
		sendMark?: Snippet;
		onNavigate?: () => void;
		/** Docked only: what the box asks for, when it is not the usual question. */
		placeholder?: string;
		/** Docked only: whether the box takes the caret when it appears. */
		autofocus?: boolean;
		/** Dialog only: whether this page has a Loremaster to take a question. */
		canAsk?: boolean;
		/** On the table screen, where a GM-only entry is marked (LOR-1795). */
		onTable?: boolean;
	} = $props();

	const t = $derived(messages(locale).shell.palette);
	const kinds = getKindCatalogue();
	const docked = $derived(placement === 'docked');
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

	/** Docked only: the dialog placement gets its focus from the dialog itself, and a
	 * panel that expands without the caret in the box is a panel you have to click
	 * twice. Local rather than bindable (#416, S11): nothing outside this component
	 * moves focus into it any more now that a suggestion chip asks instead of filling
	 * the box (#413). */
	let inputEl = $state<HTMLInputElement | null>(null);
	let entityHits = $state<EntitySearchHit[]>([]);
	let rulesHits = $state<{ id: string; title: string }[]>([]);
	let searching = $state(false);
	let requestSeq = 0;
	/** Docked only: the question already sent, so the suggestion list gets out of the
	 * answer's way until the GM edits the box again. */
	let askedQuery = $state<string | null>(null);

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
	const showResults = $derived(
		docked ? trimmedQuery.length > 0 && trimmedQuery !== askedQuery : true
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
		// Docked, with the list folded away behind an answer, there is nothing to search
		// for: the hits would be fetched and never drawn.
		clearTimeout(debounceHandle);
		const seq = ++requestSeq;
		// Pending from the keystroke, not from the request: the rows of the words before are
		// gone at once, so nothing stale can be run while the new ones are on their way.
		entityHits = [];
		rulesHits = [];
		// A local, not `searching`: reading that back would run this again when the answer lands.
		const search = !!slug && showResults && q.length > 0;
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
		if (docked || mode !== 'universe' || trimmedQuery === '') return;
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
	// session. The docked placement needs no equivalent: it is only mounted while the
	// panel is open, so it starts blank by being created.
	$effect(() => {
		if (docked || paletteState.open) return;
		query = '';
		selection = '';
		entityHits = [];
		rulesHits = [];
		searching = false;
		requestSeq += 1;
	});

	$effect(() => {
		if (docked && autofocus) inputEl?.focus();
	});

	function closePalette() {
		paletteState.open = false;
	}

	function rowSelected() {
		if (docked) onNavigate?.();
		else closePalette();
	}

	/** Issue #531, W3 = B: the dialog placement's own typed-question row, dialog mode
	 * only - the docked placement has no such row (S11, `ask()` below already sends
	 * whatever is in the box). Hands the question to the dock rather than navigating,
	 * since the dock is what asks now - see this file's own header comment. */
	function askElsewhere() {
		if (trimmedQuery.length === 0) return;
		quickAskState.pendingQuestion = trimmedQuery;
		closePalette();
	}

	function ask() {
		if (trimmedQuery.length === 0) return;
		askedQuery = trimmedQuery;
		onAsk?.(trimmedQuery);
	}

	function onWindowKeydown(event: KeyboardEvent) {
		if (docked) return; // one binding per chord, and the dialog placement owns mod+K
		if (matchesShortcut(event, paletteShortcut)) {
			event.preventDefault();
			paletteState.open = !paletteState.open;
		}
	}

	// The composer's Enter always sends (#416, S11): there is no ask row left to
	// highlight, and letting Command's own combobox handling run instead would select
	// whichever entry row happens to be first rather than asking the typed question.
	// `preventDefault` here reaches that internal handling too - `composeHandlers`
	// (svelte-toolbelt, underneath bits-ui's `Command.Root`) stops at the first handler
	// that has already prevented the default, and this one runs first.
	function onDockedKeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter') return;
		event.preventDefault();
		ask();
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#snippet input()}
	<Command.Input
		bind:value={query}
		bind:ref={inputEl}
		maxlength={MAX_QUESTION_CHARS}
		placeholder={docked ? (placeholder ?? t.askPlaceholder) : t.placeholder}
		showSearchIcon={!docked}
		trailing={docked ? sendControl : closeControl}
		growing={docked}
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

{#snippet sendControl()}
	<InputGroup.Button
		type="button"
		size="icon-xs"
		title={sendMark ? undefined : t.sendLabel}
		aria-disabled={trimmedQuery.length === 0}
		class={['aria-disabled:opacity-50', sendMark && 'w-auto gap-1.5 px-1.5']}
		onclick={ask}
	>
		<span class="sr-only">{t.sendLabel}</span>
		{@render sendMark?.()}
		<SendIcon aria-hidden="true" />
	</InputGroup.Button>
{/snippet}

<!-- What the typed words can do: ask about them, or start an entry by that name. -->
{#snippet typed()}
	<Command.Group heading={t.typedHeading}>
		{#if rows.create}
			<Command.LinkItem
				value={CREATE_ROW}
				href={`${resolve(`w/${universeSlug}/entries/new`)}?name=${encodeURIComponent(trimmedQuery)}`}
				onSelect={rowSelected}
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
					<!-- The dock asks with it, and a short balance is answered there. -->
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
				onSelect={rowSelected}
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
							onSelect={rowSelected}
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

		{#if docked}
			<!-- #416, S11: no ask row (Enter and the send control beside the input do
			     that job) and no empty-entry state - "no entries match that sentence"
			     was never true of a question, because a question was never a name. -->
			{#if trimmedQuery.length > 0}
				{#if searching}
					<Command.Group heading={t.entriesHeading}>
						<Command.Loading>{t.loadingMessage}</Command.Loading>
					</Command.Group>
				{:else if entityHits.length > 0}
					<Command.Group heading={t.entriesHeading}>
						{#each entityHits as hit (hit.id)}
							{@render entryRow(hit)}
						{/each}
					</Command.Group>
				{/if}
				{@render rulesGroup()}
			{/if}
		{:else}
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
	{/if}

	{#if !docked}
		{#if mode === 'account'}
			<Command.Group heading={t.universesHeading}>
				{#if filteredUniverses.length === 0}
					<p class="px-2 py-3 text-body text-muted">{t.noUniverseMatches(trimmedQuery)}</p>
				{:else}
					{#each filteredUniverses as universe (universe.id)}
						<Command.LinkItem href={resolve(`w/${universe.slug}`)} onSelect={rowSelected}>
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
							onSelect={rowSelected}
						>
							<action.icon aria-hidden="true" />
							<span class="min-w-0 truncate">{action.label}</span>
						</Command.LinkItem>
					{/each}
				</Command.Group>
			{/if}
		{/each}

		<Command.Empty>{t.emptyMessage}</Command.Empty>
	{/if}
{/snippet}

{#if docked}
	<!-- No dialog, no overlay, no footer: the panel around this owns its own chrome, and
	     wears the theme's colours rather than the copilot's own hue (O3's amendment).
	     #381 (R6): results render above the input rather than below it, the one
	     difference from the dialog placement's order - the docked composer is pinned to
	     the bottom of the conversation panel now, so a dropdown that opened downward
	     would have nowhere to go.
	     `Command.List` itself stays mounted regardless of `showResults` - only its
	     contents are conditional - because bits-ui's `Command.Input` reads its
	     `aria-controls` off the mounted list's id (axe: "Required ARIA attribute not
	     present" the moment the list unmounts). An empty `Command.List` has no padding
	     of its own, so this changes nothing visible: a childless list still collapses to
	     zero height exactly as the old conditional wrapper did. -->
	<Command.Root shouldFilter={false} onkeydown={onDockedKeydown} class="bg-transparent p-0">
		<Command.List class="max-h-56">
			{#if showResults}
				{@render results()}
			{/if}
		</Command.List>
		{@render input()}
	</Command.Root>
{:else}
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
{/if}
