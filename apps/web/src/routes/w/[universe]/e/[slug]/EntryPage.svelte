<script lang="ts">
	/**
	 * LOR-2237 (LV1 to LV6, over RD9): the one page an entry is read, written and decided on.
	 * Reading comes first: the name large with the kind's shape, the text, each name in it with
	 * its token. Beside it the entry's own links as a living map as tall as the first screen,
	 * with the same links as a list under it; on a phone the map is a strip that opens the full
	 * one. Everything else is quiet, under the text. Writing (`?write`) opens the writing room
	 * over the page (LOR-2264), which stays as it was underneath: unsaved text is kept in the
	 * browser until it is saved. After a save the map's wave says what is happening and the
	 * decisions happen beside it.
	 *
	 * The route mounts this once per entry, so nothing here has to be reset between entries.
	 */
	import OutOfCredits from '#lib/components/credits/OutOfCredits.svelte';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { tabTitle } from '#lib/tab-title.ts';
	import { onMount, tick, untrack } from 'svelte';
	import LockIcon from '@lucide/svelte/icons/lock';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import MaximizeIcon from '@lucide/svelte/icons/maximize-2';
	import { mentionNames, plainWords, secretLines } from '@canonry/lang';
	import { enhance } from '$app/forms';
	import { beforeNavigate, goto, onNavigate, refreshAll } from '$app/navigation';
	import WritingRoom from '#lib/components/entry/WritingRoom.svelte';
	import VersionDiff from '#lib/components/entry/VersionDiff.svelte';
	import { proseDiff } from '#lib/components/proposals/proseDiff.ts';
	import { resolve } from '$app/paths';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import RelationsPanel, { type EntryRelation } from '#lib/components/entry/RelationsPanel.svelte';
	import LinkAdder from '#lib/components/entry/LinkAdder.svelte';
	import EntryName from '#lib/components/entry/EntryName.svelte';
	import { keyboardScrollable } from '#lib/utils/keyboard-scrollable.js';
	import EntryKindChip from '#lib/components/entry/EntryKindChip.svelte';
	import AliasEditor from '#lib/components/entry/AliasEditor.svelte';
	import { postAction } from '#lib/components/entry/post-action.ts';
	import { Toast, toast } from '#lib/components/ui/toast/index.ts';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import type { EntryRename, LinkChange } from '@canonry/db';
	import type { EntityAlias } from '@canonry/lang';
	import MentionPreview from '#lib/components/entry/MentionPreview.svelte';
	import EntryMap from '#lib/components/entry/EntryMap.svelte';
	import { neighbourhood } from '#lib/components/entry/neighbourhood.ts';
	import { COVER_POSITION } from '#lib/components/media/cover-crop.ts';
	import { page } from '$app/state';
	import { messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { stripMentionSyntax, type FactSpan, type KindedTarget } from '#lib/markdown.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
	import ModelRunning from '#lib/components/copilot/ModelRunning.svelte';
	import EntryProseWithSecrets from '#lib/components/players/EntryProseWithSecrets.svelte';
	import { flaggedSentences } from '#lib/components/audit/flag-marks.ts';
	import CompleteEntryControl from '#lib/components/entry/CompleteEntryControl.svelte';
	import AfterSave from '#lib/components/entry/AfterSave.svelte';
	import ReadLine from '#lib/components/entry/ReadLine.svelte';
	import PublicEntryView from '#lib/components/players/PublicEntryView.svelte';
	import RevealedVersionNotice from '#lib/components/players/RevealedVersionNotice.svelte';
	import type { SavedMark } from '#lib/components/entry/save-wait.js';
	import EndedNote from '#lib/components/entry/EndedNote.svelte';
	import NameChoice from '#lib/components/entry/NameChoice.svelte';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import EntrySections, {
		DEFAULT_SECTIONS_OPEN,
		type SectionOpenState
	} from '#lib/components/entry/EntrySections.svelte';
	import MarkdownEditor from '#lib/components/entry/MarkdownEditor.svelte';
	import { fetchEntryNames, withPageNames } from '#lib/entry-names.ts';
	import LanguageMenu from '#lib/components/entry/LanguageMenu.svelte';
	import RoomNamesMenu from '#lib/components/entry/RoomNamesMenu.svelte';
	import SessionOrdinalControl from '#lib/components/entry/SessionOrdinalControl.svelte';
	import {
		claimDraft,
		draftKey,
		draftsUnder,
		openTabs,
		readDraft,
		settleSave,
		tabId,
		whyNotSaved,
		writeDraft,
		writeStored,
		type Kept,
		type WritingDraft
	} from '#lib/components/entry/writing-draft.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import type { FactRow } from '#lib/components/entry/FactsPanel.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let t = $derived(messages(data.locale));
	// The shipped kind this entry renders as, which is what a cover's shape and the portrait
	// suggestion read; a GM's own kind answers with the kind it sits under (LOR-1230).
	const kinds = getKindCatalogue();
	const coverKind = $derived(kinds().root(data.entity.type));
	let readUrl = $derived(resolve(`w/${data.universe.slug}/e/${data.entity.slug}`));

	// ------------------------------------------------------------------ views and writing

	/** RD11: the entry as the players see it, reached from the pane. */
	let view = $state<'gm' | 'player'>('gm');
	let writing = $derived(view === 'gm' && page.url.searchParams.has('write'));

	// Every name of the world, for writing: fetched once the page is open, again when its data is,
	// which is when a save or a new entry may have changed it, and as writing starts, which retries
	// a reading that failed.
	let names = $state.raw<{ all: KindedTarget[]; readFor: unknown } | null>(null);
	$effect(() => {
		void writing;
		const readFor = data.mentionTargets;
		void fetchEntryNames(data.universe.slug).then((read) => {
			if (read) names = { all: read, readFor };
		});
	});
	let fresh = $derived(names?.readFor === data.mentionTargets);
	// The editor draws the tokens the page does, for the names the page knows.
	let kindBySlug = $derived(new Map(data.mentionTargets.map((each) => [each.slug, each.kind])));
	let writingNames = $derived(
		(fresh ? names!.all : withPageNames<KindedTarget>(names?.all, data.mentionTargets)).map(
			(each) => ({ ...each, kind: kindBySlug.get(each.slug) ?? each.kind })
		)
	);
	const draftBase = () => draftKey((page.data.user as { id: string }).id, data.entity.id);
	/** This tab's own text of this entry. */
	const storageKey = () => `${draftBase()}:${tabId()}`;
	/** The unsaved text the page offers: this tab's, else the latest left by a tab that is gone. */
	async function findUnsaved(): Promise<Kept<WritingDraft> | null> {
		const live = await openTabs();
		const differs = (draft: WritingDraft) => draft.body !== data.entity.body;
		const own = readDraft(localStorage, storageKey());
		if (own && differs(own)) return { key: storageKey(), draft: own };
		return (
			draftsUnder(localStorage, draftBase(), readDraft, live, tabId()).find(({ draft }) =>
				differs(draft)
			) ?? null
		);
	}
	const offerUnsaved = async () => {
		const found = await findUnsaved();
		if (!writing) unsaved = found;
	};

	// svelte-ignore state_referenced_locally
	let body = $state(data.entity.body);
	// svelte-ignore state_referenced_locally
	let base = $state(data.entity.body);
	/** The draft in the browser follows `body` only once it has been read back. */
	let tracking = $state(false);
	let unsaved = $state.raw<Kept<WritingDraft> | null>(null);
	/** Discarded text, offered back for a while. */
	let discarded = $state<WritingDraft | null>(null);
	let discardedTimer: ReturnType<typeof setTimeout> | undefined;
	let editor = $state<ReturnType<typeof MarkdownEditor> | null>(null);
	let linking = $state(true);
	let ambiguous = $state(false);
	/** Names turned down while writing, which the page's data does not hold yet. */
	let turnedDown = $state.raw<string[]>([]);
	let refused = $derived(new Set([...data.notEntries, ...turnedDown]));
	let endedSlugs = $derived(new Set(data.ended.map((each) => each.slug)));
	/** The entries over by now that the saved text names. */
	let endedHere = $derived(
		data.ended.filter((each) => data.mentionTargets.some((target) => target.slug === each.slug))
	);
	/** The unsaved text the room opened with, offered once with the saved one. */
	let restored = $state<{ body: string; dropped: boolean } | null>(null);
	/** The browser would not keep the draft: leaving asks first. */
	let unkept = $state(false);
	let writeButton = $state<HTMLButtonElement | null>(null);
	let wasWriting = false;

	$effect(() => {
		if (writing) {
			untrack(() => {
				wasWriting = true;
				const entry = data.entity.id;
				void openTabs().then((live) => {
					if (!writing || data.entity.id !== entry) return;
					const draft = claimDraft(localStorage, draftBase(), tabId(), readDraft, live);
					body = draft?.body ?? data.entity.body;
					base = draft?.base ?? data.entity.body;
					restored = draft && draft.body !== data.entity.body ? { ...draft, dropped: false } : null;
					tracking = true;
					void tick().then(() => editor?.focus());
				});
			});
		} else {
			untrack(() => {
				tracking = false;
				void offerUnsaved();
				if (!wasWriting) return;
				wasWriting = false;
				// The room took the focus with it.
				void tick().then(() => {
					if (document.activeElement === document.body) writeButton?.focus({ preventScroll: true });
				});
			});
		}
	});
	$effect(() => {
		if (tracking) unkept = !writeDraft(localStorage, storageKey(), { body, base });
	});
	// A version that arrives while nothing was typed is simply the text now.
	$effect(() => {
		const current = data.entity.body;
		untrack(() => {
			if (writing && body === base && current !== base) [body, base] = [current, current];
		});
	});

	// The title travels between the page and the room's bar (motion: none where asked for less).
	onNavigate((navigation) => {
		const from = navigation.from?.url;
		const to = navigation.to?.url;
		if (
			!document.startViewTransition ||
			!from ||
			!to ||
			from.pathname !== to.pathname ||
			from.searchParams.has('write') === to.searchParams.has('write') ||
			matchMedia('(prefers-reduced-motion: reduce)').matches
		) {
			return;
		}
		document.documentElement.dataset.writingMotion = '';
		return new Promise((resume) => {
			const transition = document.startViewTransition(async () => {
				resume();
				await navigation.complete;
			});
			void transition.finished.finally(() => delete document.documentElement.dataset.writingMotion);
		});
	});

	beforeNavigate((navigation) => {
		if (!writing || !unkept || saving || body === base) return;
		// Closing or reloading the tab takes the browser's own question.
		if (navigation.willUnload || !confirm(t.entry.room.noStorage)) navigation.cancel();
	});

	function startWriting(): void {
		discarded = null;
		trouble = null;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `readUrl` is resolved
		void goto(`${readUrl}?write`, { reset: false });
	}

	function leaveWriting(): Promise<void> {
		return goto(readUrl, { reset: false, replace: true });
	}

	/** Text just thrown away is offered back for a while. */
	function offerBack(draft: WritingDraft | null): void {
		clearTimeout(discardedTimer);
		discarded = draft;
		if (draft) discardedTimer = setTimeout(() => (discarded = null), 8000);
	}

	/** The way out takes nothing with it: unsaved text is offered back on the page. */
	function leaveRoom(): void {
		if (body !== base) toast(t.entry.room.kept);
		void leaveWriting();
	}

	function useSaved(): void {
		if (!restored) return;
		restored = { body: body, dropped: true };
		[body, base] = [data.entity.body, data.entity.body];
	}

	function useDraft(): void {
		if (!restored) return;
		body = restored.body;
		restored = { body: restored.body, dropped: false };
	}

	function takeBack(draft: WritingDraft): void {
		writeDraft(localStorage, storageKey(), draft);
		startWriting();
	}

	function discardUnsaved(): void {
		if (!unsaved) return;
		offerBack(unsaved.draft);
		writeStored(localStorage, unsaved.key, null);
		unsaved = null;
		// Another tab may have left one too.
		void offerUnsaved();
	}

	let saving = $state(false);
	let saveError = $state<string | null>(null);
	let saved = $state<SavedMark | null>(null);
	/** A save that got no answer: signed out, or anything else. */
	let trouble = $state<'signedOut' | 'notSaved' | null>(null);
	/** The text saved elsewhere since the writing started, which nothing is written over until the
	 * GM has said which to keep. */
	let other = $derived(
		base === data.entity.body || data.entity.body === body ? null : data.entity.body
	);
	let refusal = $state<HTMLElement>();
	let elsewhere = $state<HTMLElement>();
	/** A refused save says so at the top, which a long text has scrolled away: it is brought to
	 * sight and to the keyboard. */
	async function showRefusal(): Promise<void> {
		await tick();
		const notice = other === null ? refusal : elsewhere;
		notice?.scrollIntoView({ block: 'center' });
		notice?.focus({ preventScroll: true });
	}
	let saveForm = $state<HTMLFormElement | null>(null);

	function keepMine(): void {
		base = data.entity.body;
		editor?.focus();
	}

	function takeOther(): void {
		if (other === null) return;
		restored = { body, dropped: true };
		[body, base] = [other, other];
		editor?.focus();
	}

	// ------------------------------------------------------------------ pane

	let review = $derived(data.review);
	let afterSave = $state<ReturnType<typeof AfterSave> | null>(null);
	let completing = $state(false);
	/** What the last completion said when it drafted nothing, and whether credits would fix it. */
	let completeMessage = $state<{ words: string; outOfCredits: boolean; cost?: number } | null>(
		null
	);

	async function onDrafted(): Promise<void> {
		await tick();
		afterSave?.focusDecisions();
	}

	let activeFact = $state<FactRow | null>(null);
	let highlightSpan = $derived<FactSpan | null>(activeFact?.span ?? null);
	let sectionsOpen = $state<SectionOpenState>({ ...DEFAULT_SECTIONS_OPEN });

	const motion = (): ScrollBehavior =>
		matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

	async function toggleFact(fact: FactRow): Promise<void> {
		activeFact = activeFact?.id === fact.id ? null : fact;
		if (!activeFact?.span) return;
		await tick();
		// The sentence is above the list: it comes into view.
		document
			.querySelector('mark.factspan')
			?.scrollIntoView({ behavior: motion(), block: 'center' });
	}

	/** LOR-1276: the mark on a sentence leads to its flag's card under the text. False when the
	 * card is not there, and the link then goes to `Da decidere`. */
	function showFlag(id: string): boolean {
		const card = document.querySelector<HTMLElement>(
			`#entry-after [data-flag-id="${CSS.escape(id)}"]`
		);
		if (!card) return false;
		card.focus({ preventScroll: true });
		// From its title down: a card with two quotes is taller than a phone.
		card.scrollIntoView({ block: 'start' });
		return true;
	}

	const mapHref = $derived(
		resolve(`w/${data.universe.slug}/map?entry=${encodeURIComponent(data.entity.slug)}`)
	);

	/** RD9, LOR-2277: what a reading made of this entry's own sentences and the GM has neither
	 * kept nor refused yet. */
	let readLinks = $derived(
		data.relations
			.filter(
				(relation) => !relation.kept && relation.read?.some((s) => s.entry.id === data.entity.id)
			)
			.map((relation) => ({
				claimIds: relation.claimIds,
				words: `${data.entity.name} ${relationWord(t.relationTypeLabel, relation)} ${relation.other.name}`,
				quote: relation.read!.find((s) => s.entry.id === data.entity.id)!.text
			}))
	);
	// A fact read is shown as the sentence it was read in: its words alone say nothing.
	let readFacts = $derived(
		data.facts
			.filter((fact) => !fact.kept && !fact.sourceEntry)
			.map((fact) => ({ claimIds: [fact.id], words: fact.statement, quote: fact.sourceExcerpt }))
	);

	/** LOR-2288: sentences written as a secret that no secret block holds. */
	let written = $derived(secretLines(data.entity.body));

	async function hideWritten(): Promise<void> {
		const count = written.length;
		const posted = await postAction<{ before: string }>('hideWritten', []);
		if (!posted.ok) return say(t.entry.links.failed);
		const { before } = posted.data;
		const after = data.entity.body;
		say(t.entry.page.hidWritten(count), [
			undo(async () => {
				const back = await postAction('save', [
					['body', before],
					['base', after]
				]);
				say(back.ok ? t.entry.identity.undone : t.entry.links.failed);
			})
		]);
	}

	async function keepRead(claimIds: string[], words: string): Promise<void> {
		const posted = await postAction<{ kept: string[] }>(
			'keepRead',
			claimIds.map((id) => ['claimId', id] as const)
		);
		if (!posted.ok) return say(t.entry.links.failed);
		const { kept } = posted.data;
		say(t.entry.page.rightFor(words), [
			undo(async () => {
				const back = await postAction(
					'unkeepRead',
					kept.map((id) => ['claimId', id] as const)
				);
				say(back.ok ? t.entry.identity.undone : t.entry.links.failed);
			})
		]);
	}

	// ------------------------------------------------------------------ the map and the links

	/** What is really happening to the last save, as `AfterSave` hears it. */
	let phase = $state<'idle' | 'reading' | 'answered'>('idle');
	let touched = $derived(review?.touched ?? []);
	/** The entries this one names or is named by, which no link already joins. */
	let named = $derived.by(() => {
		const linked = new Set(data.relations.map((relation) => relation.other.id));
		return data.mentions
			.filter((entry) => !linked.has(entry.id))
			.map(({ cites, ...other }) => ({
				other,
				validFrom: null,
				validTo: null,
				link: {
					words: cites ? t.entry.page.names : t.entry.page.namedBy,
					style: 'derived' as const,
					read: false
				}
			}));
	});
	/** A phone's strip holds fewer than the map beside the text. */
	let windowWidth = $state(0);
	let strip = $derived(windowWidth > 0 && windowWidth < 640);
	let around = $derived(
		neighbourhood(
			[
				...data.relations.map((relation) => ({
					other: relation.other,
					validFrom: relation.validFrom,
					validTo: relation.validTo,
					link: {
						words: relationWord(t.relationTypeLabel, relation),
						style: relation.derived ? ('derived' as const) : ('written' as const),
						read: relation.read !== null
					}
				})),
				...named
			],
			{
				touched,
				answered: phase === 'answered',
				mentioned: new Set(mentionNames(data.entity.body).map((name) => name.toLowerCase())),
				session: data.sessions.at(-1)?.ordinal ?? null,
				strip
			}
		)
	);
	/** One link or none needs less room than a neighbourhood. */
	let sparse = $derived(around.total <= 1);
	function openEntry(slug: string): void {
		void goto(resolve(`w/${data.universe.slug}/e/${slug}`));
	}

	/** As many links as the list shows before it is asked for the rest. */
	const FIRST_LINKS = 10;
	let allLinks = $state(false);
	let linksCard = $state<HTMLElement | null>(null);
	// Without script every link is in the list; the rest are folded once the button works.
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});
	let listed = $derived(
		allLinks || !mounted ? data.relations : data.relations.slice(0, FIRST_LINKS)
	);
	// A derived link is listed but is not one the GM wrote: the count is theirs (LOR-1236).
	let linkCount = $derived(data.relations.filter((relation) => !relation.derived).length);

	/** Who can see the entry, said under its name (guardrail 6). */
	let audience = $derived.by(() => {
		// `short` is what fits beside the kind and Write on a phone.
		const page = t.entry.page;
		if (data.entity.visibility === 'gm_only')
			return { icon: LockIcon, words: page.onlyYou, short: page.onlyYou };
		if (!data.entity.revealedIn)
			return { icon: EyeOffIcon, words: page.unrevealed, short: page.unrevealedShort };
		return data.entity.revealedIn.partial
			? { icon: EyeIcon, words: page.knownInPart, short: page.knownInPartShort }
			: { icon: EyeIcon, words: page.known, short: page.knownShort };
	});

	// ------------------------------------------------------- what was just changed (LOR-2263)

	type Action = { label: string; onclick: () => void };
	let change = $state<{
		words: string;
		actions: Action[];
		/** Entries that still write a name just dropped. */
		writers?: { name: string; slug: string }[];
	} | null>(null);
	let changeBox = $state<HTMLElement | null>(null);
	let changeTimer: ReturnType<typeof setTimeout> | undefined;

	function expireChange(): void {
		// A line the reader is on stays until they leave it.
		if (changeBox?.contains(document.activeElement) || changeBox?.matches(':hover')) {
			changeTimer = setTimeout(expireChange, 4000);
		} else change = null;
	}

	/** Says in words what was done, with the ways back. Where the control that did it has gone,
	 * the keyboard goes to the first of them. */
	function say(
		words: string,
		actions: Action[] = [],
		writers?: { name: string; slug: string }[]
	): void {
		clearTimeout(changeTimer);
		change = { words, actions, writers };
		changeTimer = setTimeout(expireChange, 12000);
		void tick().then(() => {
			if (document.activeElement === document.body) {
				changeBox?.querySelector('button')?.focus({ preventScroll: true });
			}
		});
	}
	onMount(() => () => clearTimeout(changeTimer));

	const undo = (run: () => Promise<unknown>): Action => ({
		label: t.entry.page.undo,
		onclick: () => {
			change = null;
			void run();
		}
	});

	async function putNamesBack(
		before: { name: string; aliases: EntityAlias[] },
		after?: string
	): Promise<void> {
		const posted = await postAction<{ nameError: string }>('rename', [
			['name', before.name],
			['aliases', JSON.stringify(before.aliases)],
			...(after ? [['after', after] as const] : [])
		]);
		say(posted.ok ? t.entry.identity.undone : (posted.data?.nameError ?? t.entry.links.failed));
	}

	/** Takes one other name away. Its undo puts that name back and nothing else, so what was
	 * renamed or named since stays. */
	async function dropName(name: string): Promise<void> {
		const posted = await postAction<{
			dropped: EntityAlias[];
			writers: { name: string; slug: string }[];
		}>('forgetName', [['name', name]]);
		if (!posted.ok) return say(t.entry.links.failed);
		const { dropped, writers } = posted.data;
		say(
			t.entry.identity.dropped(name),
			[
				undo(async () => {
					const back = await postAction('restoreName', [['aliases', JSON.stringify(dropped)]]);
					say(back.ok ? t.entry.identity.undone : t.entry.links.failed);
				})
			],
			writers
		);
	}

	function renamed(rename: EntryRename): void {
		const { revisionId, before, kept } = rename;
		if (!revisionId) return;
		const back = undo(() => putNamesBack(before, revisionId));
		if (!kept) return say(t.entry.identity.renamed, [back]);
		say(t.entry.identity.renamedKept(before.name), [
			{ label: t.entry.identity.dropOld, onclick: () => void dropName(before.name) },
			back
		]);
	}

	function kindChanged(was: string, stamp: string): void {
		const word = (key: string) => kinds().label(key, t.proposals.diffCard.entityTypeLabel);
		say(t.entry.identity.kindNow(word(data.entity.type)), [
			undo(async () => {
				const posted = await postAction<{ kindError: string }>('setKind', [
					['kind', was],
					['confirm', 'all'],
					['after', stamp]
				]);
				say(posted.ok ? t.entry.identity.undone : (posted.data?.kindError ?? t.entry.links.failed));
			})
		]);
	}

	function linksChanged(words: string, links: LinkChange): void {
		say(links.onlyYou ? `${words} ${t.entry.links.keptToYou}` : words, [
			undo(async () => {
				const posted = await postAction<{ linkError: string }>('undoLinks', [
					...links.removed.map((id) => ['removed', id] as const),
					...(links.added ? [['added', links.added] as const] : [])
				]);
				say(posted.ok ? t.entry.identity.undone : (posted.data?.linkError ?? t.entry.links.failed));
			})
		]);
	}

	async function takeOut(claimIds: string[], words: string): Promise<void> {
		const posted = await postAction<{ links: LinkChange; linkError: string }>(
			'changeLinks',
			claimIds.map((id) => ['claimId', id] as const)
		);
		if (!posted.ok) return say(posted.data?.linkError ?? t.entry.links.failed);
		linksChanged(words, posted.data.links);
	}
	const removeLink = (relation: EntryRelation, link: string) =>
		takeOut(
			relation.claimIds,
			(relation.read ? t.entry.links.removedRead : t.entry.links.removed)(link)
		);
	const removeRead = (claimIds: string[], words: string) =>
		takeOut(claimIds, t.entry.links.removedRead(words));

	let addingLink = $state(false);
	let addButton = $state<HTMLButtonElement | null>(null);

	async function closeAdder(): Promise<void> {
		addingLink = false;
		await tick();
		addButton?.focus();
	}

	let stillWritten = $derived(t.entry.identity.stillWritten('\u0000').split('\u0000'));

	// ------------------------------------------------------------------ media

	// The GM's own media route; `/p/<slug>` resolves its own (guardrail 6).
	let coverUrl = $derived(
		data.entity.coverAssetId
			? resolve(`w/${data.universe.slug}/e/${data.entity.slug}/media/${data.entity.coverAssetId}`)
			: null
	);
	let picturesUrl = $derived(resolve(`w/${data.universe.slug}/e/${data.entity.slug}/media`));
	let pictures = $derived(data.media.assets.filter((asset) => asset.mimeType.startsWith('image/')));

	/** Who can see it is changed under the text, where the players' part is. */
	async function showPlayers(): Promise<void> {
		const part = document.getElementById('entry-players');
		part?.scrollIntoView({ behavior: motion(), block: 'center' });
		part?.focus({ preventScroll: true });
	}
	let title = $derived(
		view === 'player' ? (data.playersView?.entity.name ?? data.entity.name) : data.entity.name
	);
	// The longer the name the smaller the type, so that the row under it stays on the first screen.
	let titleType = $derived(
		`font-display text-ink ${
			title.length > 90
				? 'text-title font-semibold'
				: title.length > 40
					? 'text-head'
					: title.length > 16
						? 'text-head @min-[38rem]:text-page-title'
						: 'text-page-title'
		}`
	);
</script>

<svelte:head><title>{tabTitle(data.entity.name, data.universe.name)}</title></svelte:head>

<!-- LOR-1581: the "Players view" is what `/p` shows of this entry and nothing else, under the
     name the players know it by. No proposal, marking or GM control is drawn there; only the
     way back. -->
<Page width="wide" bare {title}>
	<div class="@container">
		<div class={['entry-layout', view === 'player' && 'entry-alone']}>
			<header class="entry-head min-w-0 rounded-t-surface bg-panel">
				<div class={['entry-top', view === 'player' && 'entry-top-plain']}>
					{#if view === 'gm'}
						<!-- The picture left of the name; pressing it opens the entry's pictures. With none,
						     the kind's own shape, as the map draws it. -->
						<a
							href={picturesUrl}
							class={[
								'entry-cover group relative grid place-items-center overflow-hidden rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
								coverUrl ? 'bg-panel-2' : 'text-ink-2 hover:bg-panel-2'
							]}
							aria-label={coverUrl ? t.entry.sections.images : t.entry.cover.placeholderAction}
							title={coverUrl ? t.entry.sections.images : t.entry.cover.placeholderAction}
							data-entry-cover
							data-empty={coverUrl ? undefined : ''}
						>
							{#if coverUrl}
								<img
									src={coverUrl}
									alt=""
									class="absolute inset-0 h-full w-full object-cover transition-transform duration-panel ease-arrive group-hover:scale-105"
									style="object-position: {COVER_POSITION[coverKind]}"
								/>
							{:else}
								<KindSymbol
									kind={coverKind}
									size="lg"
									class="transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0"
								/>
								<PlusIcon
									class="absolute size-6 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
									aria-hidden="true"
								/>
							{/if}
						</a>
					{/if}
					<div class="entry-name min-w-0" data-title-anchor="read">
						{#if view === 'player'}
							<h1 class="{titleType} text-balance [overflow-wrap:anywhere]">{title}</h1>
						{:else}
							<EntryName
								name={data.entity.name}
								universeSlug={data.universe.slug}
								locale={data.locale}
								class={titleType}
								onRenamed={renamed}
							/>
						{/if}
					</div>
					{#if view === 'gm'}
						<!-- One row under the name: the kind, who can see it, and Write at its end. -->
						<div class="entry-row" data-entry-identity>
							<EntryKindChip
								kind={data.entity.type}
								locale={data.locale}
								onChanged={kindChanged}
								onRefused={(words) => say(words)}
							/>
							<Chip
								class="order-last min-h-9 min-w-0 basis-full justify-start gap-1.5 rounded-md bg-transparent px-2 text-left leading-tight font-medium text-muted hover:bg-panel-2 @min-[30rem]:order-none @min-[30rem]:basis-auto"
								onclick={() => void showPlayers()}
							>
								<audience.icon class="size-4 shrink-0" aria-hidden="true" />
								{audience.words}
							</Chip>
							<Button
								bind:ref={writeButton}
								type="button"
								size="sm"
								class="ml-auto shrink-0"
								onclick={startWriting}
							>
								{t.entry.page.write}
							</Button>
						</div>
						<div class="entry-also">
							<AliasEditor aliases={data.entity.aliases} locale={data.locale} />
						</div>
					{/if}
				</div>
			</header>

			{#if view === 'player'}
				<div class="entry-body rounded-b-surface bg-panel px-5 pt-3 pb-8 @min-[52rem]:px-10">
					<div class="mb-6 flex min-h-11 flex-wrap items-center justify-between gap-2">
						<p class="text-meta text-ink-2">
							{data.playersView
								? t.entry.prose.playerPreviewActive
								: t.entry.prose.playersViewNothing}
						</p>
						<Button type="button" variant="secondary" size="sm" onclick={() => (view = 'gm')}>
							{t.entry.page.backToGm}
						</Button>
					</div>
					{#if data.playersView}
						<PublicEntryView
							universe={data.universe}
							view={data.playersView}
							locale={data.locale}
						/>
					{/if}
				</div>
			{:else}
				<div
					class={[
						'entry-body min-w-0 rounded-b-surface bg-panel px-5 pt-4 pb-6 @min-[52rem]:min-h-[calc(100dvh-22rem)] @min-[52rem]:px-9.5 @min-[52rem]:pb-10'
					]}
				>
					{#if data.olderVersion}
						<div class="mb-3">
							<RevealedVersionNotice
								drift={data.olderVersion}
								universeSlug={data.universe.slug}
								locale={data.locale}
								quiet
							/>
						</div>
					{/if}

					<!-- Only what there is to say about this text: unsaved, saved. -->
					{#if discarded || unsaved || saved || data.notReadYet}
						<div class="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1" data-entry-row>
							{#if discarded}
								<span class="text-meta text-ink-2" role="status">{t.entry.page.discarded}</span>
								<Button
									type="button"
									variant="link"
									size="sm"
									onclick={() => discarded && takeBack(discarded)}
								>
									{t.entry.page.undo}
								</Button>
							{:else if unsaved}
								<span class="text-meta font-semibold text-warn">{t.entry.page.unsaved}</span>
								<Button type="button" variant="secondary" size="sm" onclick={startWriting}>
									{t.entry.page.resume}
								</Button>
								<Button type="button" variant="ghost" size="sm" onclick={discardUnsaved}>
									{t.entry.page.discard}
								</Button>
							{/if}
							{#if saved}
								<Badge variant="ok">{t.entry.page.saved}</Badge>
							{/if}
							{#if data.notReadYet}
								<span class="text-meta text-muted" data-not-read-yet>
									{t.entry.complete.notReadYet}
								</span>
							{/if}
						</div>
					{/if}
					{#if !data.universe.aiEnabled}
						<!-- Guardrail 4: the reason is a plain, always-visible sentence. -->
						<div class="mb-5">
							<LoremasterFace face="asleep" sentence={t.entry.complete.aiOff} size={32} />
						</div>
					{/if}
					<EntryProseWithSecrets
						body={data.entity.body}
						universeSlug={data.universe.slug}
						mentionTargets={data.mentionTargets}
						publicMentionTargets={data.publicMentionTargets}
						locale={data.locale}
						language={data.entity.language}
						{highlightSpan}
						markedSentences={new Map(
							(review ? data.markedSentences : []).map((m) => [
								m.sentence,
								{ proposalId: m.proposalId, planId: m.planId }
							])
						)}
						showViewControl={false}
						cover={data.entity.coverAssetId}
						flags={data.audit.flags}
						entrySlug={data.entity.slug}
						onFlag={showFlag}
						linkNames
					/>
					{#if written.length > 0}
						<div class="mt-3 max-w-entry rounded-lg bg-panel-2 px-4 py-3" data-written-row>
							<p class="text-meta text-ink-2">{t.entry.page.written(written.length)}</p>
							<ul class="mt-1.5 flex flex-col gap-1">
								{#each written as sentence, index (index)}
									<li
										class="border-l-[3px] border-warn pl-3 font-serif text-body break-words text-ink"
									>
										{plainWords(sentence).replace(/^[-*]\s+/, '')}
									</li>
								{/each}
							</ul>
							<Button
								type="button"
								variant="secondary"
								size="sm"
								class="mt-2.5"
								onclick={hideWritten}
							>
								{t.entry.page.hideWritten}
							</Button>
						</div>
					{/if}
					{#if data.origin}
						<div class="mt-2" data-origin>
							<EvidenceQuote quote={data.origin.quote}>
								<InlineLink href={resolve(`w/${data.universe.slug}/e/${data.origin.entry.slug}`)}>
									{t.entry.review.sentenceMentions(data.origin.entry.name)}
								</InlineLink>
							</EvidenceQuote>
						</div>
					{/if}
					{#if readLinks.length + readFacts.length > 0}
						<ReadLine
							links={readLinks}
							facts={readFacts}
							locale={data.locale}
							onRight={(line) => void keepRead(line.claimIds, line.words)}
							onWrong={(line) => void removeRead(line.claimIds, line.words)}
						/>
					{/if}
					{#key data.entity.id}
						<AfterSave
							bind:this={afterSave}
							bind:phase
							{review}
							flags={data.audit.flags}
							ended={endedHere}
							universeSlug={data.universe.slug}
							entry={data.entity}
							entries={writingNames}
							aiEnabled={data.universe.aiEnabled}
							{saved}
							locale={data.locale}
							onThisEntryChanged={() => void refreshAll()}
							checkPrice={data.savePrice}
						/>
					{/key}
					<div class="mt-4 empty:hidden">
						<CompleteEntryControl
							aiEnabled={data.universe.aiEnabled}
							price={data.complete.price}
							locale={data.locale}
							bind:running={completing}
							onMessage={(message) => (completeMessage = message)}
							onDrafted={() => void onDrafted()}
						/>
						{#if data.universe.aiEnabled && !data.complete.emptyIsFree && data.complete.price > 0}
							<p class="text-meta text-muted">
								{t.entry.complete.emptyNowCharged}
								<Cost credits={data.complete.price} what={t.entry.complete.hint} gate={false} />
							</p>
						{/if}
					</div>
					{#if pictures.length > 0}
						<ul
							class="relative mt-6 flex gap-2 overflow-x-auto p-0.5"
							use:keyboardScrollable={t.entry.sections.images}
						>
							{#each pictures as picture (picture.id)}
								<li class="shrink-0">
									<a
										href="{picturesUrl}?v={picture.id}"
										class="relative block h-27.5 w-23 overflow-hidden rounded-lg bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
										aria-label={t.entry.sections.images}
									>
										<img
											src={resolve(
												`w/${data.universe.slug}/e/${data.entity.slug}/media/${picture.id}`
											)}
											alt=""
											loading="lazy"
											class="h-full w-full object-cover object-top"
										/>
										{#if picture.gmOnly}
											<span
												class="absolute inset-x-1 bottom-1 rounded-sm bg-primary px-1 py-0.5 text-meta font-semibold text-primary-foreground"
											>
												{t.entry.page.onlyYou}
											</span>
										{/if}
									</a>
								</li>
							{/each}
							<li class="shrink-0">
								<a
									href={picturesUrl}
									class="grid h-27.5 w-23 place-items-center rounded-lg bg-panel-2 text-ink-2 hover:bg-frame-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
									aria-label={t.entry.media.upload.button}
								>
									<PlusIcon class="size-6" aria-hidden="true" />
								</a>
							</li>
						</ul>
					{/if}
				</div>

				{#if view === 'gm'}
					<div class="entry-names">
						<AliasEditor aliases={data.entity.aliases} locale={data.locale} />
					</div>
				{/if}
				<div class="entry-side">
					<div
						class={[
							'entry-map relative bg-panel pt-2 @min-[52rem]:rounded-surface @min-[52rem]:pt-0 @min-[52rem]:pb-0'
						]}
					>
						<div
							class={[
								'h-30 @min-[36rem]:h-56 @min-[52rem]:transition-[height] @min-[52rem]:duration-panel @min-[52rem]:ease-arrive',
								sparse ? '@min-[52rem]:h-64' : '@min-[52rem]:h-[max(24rem,calc(100dvh-8rem))]'
							]}
						>
							<EntryMap
								entry={data.entity}
								neighbours={around.shown}
								named={around.named}
								reading={phase === 'reading'}
								label={t.entry.page.map(data.entity.name)}
								onopen={openEntry}
							/>
						</div>
						<!-- On a phone the whole strip opens the full map on this entry. -->
						<!-- For a finger; a keyboard and a reader have the button. -->
						<a
							href={mapHref}
							class="absolute inset-0 @min-[52rem]:hidden"
							tabindex="-1"
							aria-hidden="true"
						></a>
						<Button
							href={mapHref}
							variant="secondary"
							size="icon"
							class="absolute top-3 right-3 @max-[52rem]:pointer-events-none @max-[52rem]:opacity-0 @max-[52rem]:focus-visible:opacity-100"
							aria-label={t.entry.page.openInMap}
							title={t.entry.page.openInMap}
						>
							<MaximizeIcon aria-hidden="true" />
						</Button>
						<!-- What a strip has no room for is counted on it, and listed under the text. -->
						{#if around.more > 0}
							<p
								class="pointer-events-none absolute right-3 bottom-0 text-meta font-semibold text-muted"
								data-more-on-map
							>
								+{around.more}
							</p>
						{/if}
						{#if around.total > around.shown.length}
							<p
								class="pointer-events-none absolute bottom-2 left-5 text-meta text-muted @max-[52rem]:sr-only"
							>
								{t.entry.page.shownOnMap(around.shown.length, around.total)}
							</p>
						{/if}
					</div>

					<div class="entry-now space-y-4 empty:hidden">
						{#if completing}
							<div class="rounded-surface bg-panel p-4">
								<ModelRunning label={t.entry.complete.running} locale={data.locale} />
							</div>
						{:else if completeMessage?.outOfCredits}
							<!-- The press may be a column away from its answer. -->
							<div {@attach (card) => card.scrollIntoView({ block: 'center' })}>
								<OutOfCredits title={completeMessage.words} cost={data.complete.price} />
							</div>
						{:else if completeMessage}
							<p class="rounded-surface bg-panel p-4 text-meta text-muted">
								{completeMessage.words}
								{#if completeMessage.cost}
									<Cost credits={completeMessage.cost} what={t.entry.complete.hint} gate={false} />
								{/if}
							</p>
						{/if}
					</div>

					<section
						bind:this={linksCard}
						id="entry-detail-relations"
						class="entry-links relative scroll-mt-4 rounded-surface bg-panel p-5 @min-[52rem]:p-6"
						aria-labelledby="entry-links-title"
					>
						<h2 id="entry-links-title" class="mb-3 font-display text-head text-ink">
							{t.entry.sections.relations}
							<span class="font-sans text-meta font-normal text-muted">{linkCount}</span>
						</h2>
						<RelationsPanel
							relations={listed}
							universeSlug={data.universe.slug}
							locale={data.locale}
							sessions={data.sessions}
							onRemove={(relation, link) => void removeLink(relation, link)}
						>
							{#snippet correction(relation, close)}
								<LinkAdder
									universeSlug={data.universe.slug}
									entrySlug={data.entity.slug}
									entryKind={data.entity.type}
									verbs={data.verbs}
									locale={data.locale}
									replace={{
										claimIds: relation.claimIds,
										slug: relation.other.slug,
										key: relation.key,
										direction: relation.direction,
										onlyYou: relation.onlyYou
									}}
									onDone={(links, link) => {
										close();
										linksChanged(t.entry.links.corrected(link), links);
									}}
									onCancel={close}
								/>
							{/snippet}
						</RelationsPanel>
						{#if mounted && data.relations.length > FIRST_LINKS}
							<Button
								type="button"
								variant="ghost"
								size="sm"
								class="mt-3"
								aria-expanded={allLinks}
								onclick={() => (allLinks = !allLinks)}
							>
								{allLinks
									? t.entry.page.fewerLinks
									: t.entry.page.moreLinks(data.relations.length - FIRST_LINKS)}
							</Button>
						{/if}
						{#if addingLink}
							<LinkAdder
								universeSlug={data.universe.slug}
								entrySlug={data.entity.slug}
								entryKind={data.entity.type}
								verbs={data.verbs}
								locale={data.locale}
								onDone={(links, link) => {
									void closeAdder();
									linksChanged(t.entry.links.added(link), links);
								}}
								onCancel={() => void closeAdder()}
							/>
						{:else}
							<Button
								bind:ref={addButton}
								type="button"
								variant="secondary"
								class="mt-3 min-h-12 w-full"
								onclick={() => (addingLink = true)}
							>
								<PlusIcon aria-hidden="true" />
								{t.entry.links.add}
							</Button>
						{/if}
						{#if data.citedIn.length > 0}
							<div class="mt-5" data-cited-in>
								<h2 class="mb-1 font-display text-head text-ink">
									{t.entry.page.citedIn}
									<span class="font-sans text-meta font-normal text-muted">
										{data.citedIn.length}
									</span>
								</h2>
								<ul class="flex flex-wrap gap-x-4">
									{#each data.citedIn as entry (entry.slug)}
										<li class="flex min-h-11 items-center gap-1.5">
											<KindSymbol
												kind={entry.root}
												label={kinds().label(entry.type, t.proposals.diffCard.entityTypeLabel)}
												size="sm"
												class="size-5"
											/>
											<InlineLink
												href={resolve(`w/${data.universe.slug}/e/${entry.slug}`)}
												data-entry-slug={entry.slug}
												class="font-semibold break-words"
											>
												{entry.name}
											</InlineLink>
										</li>
									{/each}
								</ul>
							</div>
						{/if}
						<MentionPreview
							container={linksCard}
							universeSlug={data.universe.slug}
							surface="gm"
							locale={data.locale}
						/>
					</section>
				</div>

				<div class="entry-about min-w-0 empty:hidden">
					<EntrySections
						universeSlug={data.universe.slug}
						onPlayersView={() => {
							view = 'player';
							// The preview is shorter than the page: Safari would keep the old scroll
							// and show nothing (LOR-2272).
							document.getElementById('main')?.scrollTo({ top: 0 });
						}}
						entityId={data.entity.id}
						visibility={data.entity.visibility}
						facts={data.facts}
						notReadYet={data.notReadYet}
						history={data.history}
						bind:open={sectionsOpen}
						activeFactId={activeFact?.id ?? null}
						onFactToggle={(fact) => void toggleFact(fact)}
						entrySlug={data.entity.slug}
						revealedIn={data.entity.revealedIn}
						locale={data.locale}
					/>
					<p class="px-5 py-4 text-meta @min-[52rem]:px-7">
						<InlineLink href={resolve(`w/${data.universe.slug}/e/${data.entity.slug}/delete`)}>
							{t.entry.deletion.link}
						</InlineLink>
					</p>
				</div>
			{/if}
		</div>
		<!-- At the foot of the screen while anything of the page is on it, above the shell's bars. -->
		<div
			bind:this={changeBox}
			class="pointer-events-none sticky bottom-3 z-30 mx-auto mt-3 w-fit empty:hidden"
			aria-live="polite"
		>
			{#if change}
				<Toast class="pointer-events-auto" action={change.actions}>
					{change.words}
					{#if change.writers && change.writers.length > 0}
						{stillWritten[0]}{#each change.writers as writer, index (writer.slug)}{index > 0
								? ', '
								: ''}<a
								class="underline underline-offset-4"
								href={resolve(`w/${data.universe.slug}/e/${writer.slug}`)}
							>
								{writer.name}
							</a>{/each}{stillWritten[1]}
					{/if}
				</Toast>
			{/if}
		</div>
	</div>
</Page>

<!-- Outside the page's containers, so that it is the window's and not a column's. -->
{#if writing}
	<WritingRoom
		locale={data.locale}
		title={data.entity.name}
		{saving}
		saveDisabled={other !== null}
		onSave={() => saveForm?.requestSubmit()}
		onLeave={leaveRoom}
		players={{
			universeSlug: data.universe.slug,
			body,
			targets: data.publicMentionTargets,
			privatePictures: data.media.assets.filter((asset) => asset.gmOnly).map((asset) => asset.id),
			unseen: data.entity.visibility === 'gm_only'
		}}
	>
		{#snippet menu()}
			<RoomNamesMenu
				locale={data.locale}
				{linking}
				{ambiguous}
				onLinking={(on) => editor?.setLinking(on)}
			/>
			<LanguageMenu
				language={data.entity.language}
				languageSource={data.entity.languageSource}
				locale={data.locale}
			/>
		{/snippet}

		{#snippet price()}
			{#if data.savePrice}
				<!-- A phone's button is the word alone. -->
				<span class="max-sm:hidden">
					<Cost credits={data.savePrice} upTo what={t.credits.paid.save} />
				</span>
			{/if}
		{/snippet}

		<div class="space-y-3 pt-2 empty:hidden">
			{#if trouble}
				<p class="text-meta font-medium text-danger" role="alert">
					{t.entry.room[trouble]}
					{#if trouble === 'signedOut'}
						<InlineLink href={resolve('auth/sign-in')} target="_blank">
							{t.entry.room.signIn}
						</InlineLink>
					{/if}
				</p>
			{/if}
			{#if saveError}
				<p
					bind:this={refusal}
					tabindex="-1"
					class="rounded-xs text-meta font-medium text-danger"
					role="alert"
				>
					{saveError}
				</p>
			{/if}
			{#if unkept}
				<p class="text-meta font-medium text-warn" role="alert">{t.entry.room.noStorage}</p>
			{/if}
			{#if other !== null}
				<section
					bind:this={elsewhere}
					tabindex="-1"
					class="rounded-lg bg-panel-2 p-4 outline-none"
					aria-labelledby="entry-elsewhere"
					data-changed-elsewhere
				>
					<h2 id="entry-elsewhere" class="text-body font-semibold text-ink" role="alert">
						{t.entry.room.changedElsewhere}
					</h2>
					<p class="mt-1 mb-3 text-meta text-muted">{t.entry.room.difference}</p>
					<VersionDiff
						diff={proseDiff(stripMentionSyntax(other), stripMentionSyntax(body))}
						locale={data.locale}
					/>
					<div class="mt-3 flex flex-wrap gap-2">
						<Button type="button" onclick={keepMine}>{t.entry.room.keepMine}</Button>
						<Button type="button" variant="ghost" onclick={takeOther}>
							{t.entry.room.takeSaved}
						</Button>
					</div>
				</section>
			{:else if restored && (restored.dropped ? body === data.entity.body : body === restored.body)}
				<p class="flex flex-wrap items-center gap-x-3 text-meta text-muted" role="status">
					{restored.dropped ? t.entry.room.draftDropped : t.entry.room.restored}
					<Button
						type="button"
						variant="link"
						size="sm"
						onclick={restored.dropped ? useDraft : useSaved}
					>
						{restored.dropped ? t.entry.room.restoreDraft : t.entry.room.useSaved}
					</Button>
				</p>
			{/if}
		</div>

		<MarkdownEditor
			bind:this={editor}
			room
			bind:value={body}
			targets={writingNames}
			namesLoading={names === null}
			selfSlug={data.entity.slug}
			label={t.entry.room.label(data.entity.name)}
			bind:linking
			bind:ambiguous
			ended={endedSlugs}
			{refused}
			tint={(text) =>
				flaggedSentences(text, data.entity.slug, data.audit.flags).flatMap((mark) => mark.parts)}
			locale={data.locale}
			imageInsert={{
				universeSlug: data.universe.slug,
				entitySlug: data.entity.slug,
				assets: data.media.assets.filter((asset) => asset.mimeType.startsWith('image/')),
				aiEnabled: data.universe.aiEnabled,
				hasImageStyle: data.universe.hasImageStyle,
				picture: data.media.picture
			}}
		>
			{#snippet choice(found, close)}
				{#if found.kind === 'ended'}
					{@const ended = data.ended.find((each) => each.slug === found.slug)}
					{#if ended}
						<EndedNote {ended} universeSlug={data.universe.slug} locale={data.locale} apart />
					{/if}
				{:else}
					<NameChoice
						name={found.name}
						sentence={found.sentence}
						universeSlug={data.universe.slug}
						entitySlug={data.entity.slug}
						locale={data.locale}
						onMade={() => linking && editor?.linkName(found.name, found.sentence)}
						onUndone={() => editor?.unlinkName(found.name)}
						onRefused={() => (turnedDown = [...turnedDown, found.name.toLowerCase()])}
						onClose={close}
					/>
				{/if}
			{/snippet}
		</MarkdownEditor>
		<form
			bind:this={saveForm}
			method="POST"
			action="?/save"
			use:enhance={() => {
				saving = true;
				saveError = null;
				trouble = null;
				const sent = body;
				return async ({ result, update }) => {
					if (result.type === 'success' && result.data?.saved) {
						const mark = result.data.saved as SavedMark;
						tracking = false;
						await update({ reset: false });
						saved = mark;
						const then = settleSave(localStorage, storageKey(), {
							sent,
							current: body,
							saved: data.entity.body
						});
						if (then === 'leave') {
							await leaveWriting();
							// The saved page is read from its top, unless the save has something to ask.
							document.getElementById('main')?.scrollTo(0, 0);
							void afterSave?.reveal();
						} else {
							base = data.entity.body;
							tracking = true;
						}
						void refreshLoremaster(data.universe.slug);
					} else if (result.type === 'failure') {
						// The entry moved on: read it again, and the two texts are set side by side.
						if (typeof result.data?.conflict === 'string') await refreshAll();
						else saveError = String(result.data?.saveError ?? '');
						void showRefusal();
					} else {
						// An error page would take the room, and with it the place in the text.
						trouble = await whyNotSaved();
					}
					saving = false;
				};
			}}
		>
			<input type="hidden" name="body" value={body} />
			<input type="hidden" name="base" value={base} />
		</form>

		{#if data.entity.sessionOrdinal !== null}
			<div class="mt-6">
				<SessionOrdinalControl
					ordinal={data.entity.sessionOrdinal}
					locale={data.locale}
					universeSlug={data.universe.slug}
				/>
			</div>
		{/if}
	</WritingRoom>
{/if}

<svelte:window bind:innerWidth={windowWidth} />

<style>
	/* One column, in the order a phone reads it: the name, the map's strip, the text with what a
	 * save asks under it, then the rest. The side's own box steps out of the way so its parts can stand
	 * among the others. */
	.entry-layout {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: 84rem;
		margin-inline: auto;
	}
	.entry-side {
		display: contents;
	}
	.entry-head {
		order: 1;
		container: entry-head / inline-size;
	}
	/* The picture beside the name and the row under it, as tall as the two; the other names on a
	 * line of their own below. On a phone the row has the whole width, and who can see the entry
	 * takes a line of its own under the kind and Write. */
	.entry-top {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		grid-template-areas:
			'cover name'
			'row row'
			'also also';
		align-items: center;
		gap: 0.25rem 1rem;
		padding: 1.25rem 1.25rem 0.25rem;
	}
	.entry-top-plain {
		display: block;
	}
	.entry-cover {
		grid-area: cover;
		align-self: start;
		width: 4.5rem;
		height: 5.625rem;
	}
	.entry-name {
		grid-area: name;
	}
	/* With no picture, the kind's shape takes its own width and stands at the left, by the name. */
	.entry-cover[data-empty] {
		align-self: center;
		justify-items: start;
		width: 3rem;
		height: 3rem;
	}
	.entry-row {
		grid-area: row;
		display: flex;
		min-width: 0;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem;
	}
	.entry-also {
		grid-area: also;
		min-width: 0;
		display: none;
	}
	/* On one column the other names come after the text: an entry opens on its words. */
	.entry-names {
		order: 5;
		margin-top: 1rem;
		border-radius: var(--radius-surface);
		background: var(--color-panel);
		padding: 0.75rem 1.25rem;
	}
	@container entry-head (min-width: 30rem) {
		.entry-top {
			grid-template-areas:
				'cover name'
				'cover row'
				'also also';
			padding: 1.25rem 2.375rem 0.25rem;
		}
		/* Whatever height the picture has over the two goes above and below them. */
		.entry-name {
			align-self: end;
		}
		.entry-row {
			align-self: start;
			flex-wrap: nowrap;
		}
	}
	@container entry-head (min-width: 38rem) {
		.entry-top {
			padding-top: 1.875rem;
		}
		.entry-cover:not([data-empty]) {
			width: 6.25rem;
			height: 7.5rem;
		}
	}
	.entry-map {
		order: 6;
		margin-top: 1rem;
	}
	.entry-body {
		order: 4;
	}
	.entry-now {
		order: 5;
		margin-top: 1rem;
	}
	.entry-links {
		order: 7;
		margin-top: 1rem;
	}
	.entry-about {
		order: 8;
		margin-top: 1rem;
	}

	/* Two columns once the page has room for both, whatever is open beside it. */
	@container (min-width: 52rem) {
		.entry-layout:not(.entry-alone) {
			display: grid;
			grid-template-columns: minmax(0, 1fr) clamp(18rem, 42%, 30rem);
			grid-template-rows: auto auto 1fr;
			column-gap: 1rem;
			align-items: start;
		}
		.entry-head {
			grid-area: 1 / 1;
		}
		.entry-also {
			display: block;
		}
		.entry-names {
			display: none;
		}
		.entry-map {
			margin-top: 0;
		}
		.entry-body {
			grid-area: 2 / 1;
		}
		.entry-about {
			grid-area: 3 / 1;
		}
		.entry-side {
			display: flex;
			flex-direction: column;
			gap: 1rem;
			min-width: 0;
			grid-column: 2;
			grid-row: 1 / span 3;
		}
		.entry-now,
		.entry-links {
			margin: 0;
		}
	}
</style>
