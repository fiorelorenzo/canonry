<script lang="ts" module>
	import type { MentionTarget } from '#lib/markdown.ts';
	import type { MediaGalleryData } from '../media/MediaGallery.svelte';

	/** What the preview needs that the writing surface does not, passed straight through
	 * from the entry route's `load`. Optional at the call site for the same reason
	 * `ImageInsertContext` is: the works/node editor mounts this component with no entity
	 * behind it, so there is no entry page for its preview to agree with, and it gets the
	 * writing surface alone rather than a preview that renders through a different
	 * component than the one its own reader will see. */
	export interface EditorPreviewContext {
		universeSlug: string;
		/** `publicMentionTargetsFrom(mentionTargets)`, computed server-side in the route's
		 * own `load` (#220) exactly as the read page computes it: this is what
		 * `EntryProseWithSecrets` resolves mentions against inside its player preview, and
		 * deriving it here in the browser would mean a second copy of the `gm_only` rule. */
		publicMentionTargets: MentionTarget[];
	}

	/** What the editor's own image button needs to open `MediaGallery.svelte` in pick
	 * mode (issue #253, #385) - the works/node editor mounts this component with no
	 * entity behind it, so the toolbar's image button stays hidden there instead of
	 * opening a picker with nothing to place. `entityName`/`entityType` are
	 * threaded through from the edit route's own `load` rather than re-derived, so a
	 * pick-mode gallery and a full-mode one never disagree about what an entry can and
	 * cannot do. */
	export interface ImageInsertContext {
		universeSlug: string;
		entitySlug: string;
		entityName: string;
		entityType: string;
		assets: MediaGalleryData['assets'];
		aiEnabled: boolean;
		/** Issue #408, decision S3: threaded straight through into the pick-mode
		 * `MediaGallery` below - the actual generate-control gating lives there. */
		hasImageStyle: boolean;
		/** #258: what one in-body image costs and which model draws it. `model` is null
		 * when `image_model_config` has no active `scene` row, which is the only state in
		 * which the generate button is withheld. */
		scene: { price: number; model: { provider: string; modelId: string } | null };
	}
</script>

<script lang="ts">
	/**
	 * The editor, B2 = C and G4 = A: text stays markdown (the `<textarea>` underneath is
	 * the actual stored form, character for character), decorated live by laying a
	 * read-only backdrop of `decorate.ts`'s output directly behind a transparent textarea -
	 * the two stay pixel-aligned because they are, character for character, the same
	 * string. A real `<textarea>` is what's typed into, so the browser owns typing, the
	 * caret, undo/redo and IME composition; this component only restores the selection
	 * after a *programmatic* edit (a toolbar click or a mention pick), never during typing.
	 *
	 * Round twelve, Q4, adds the preview, and the shape it takes falls out of the two
	 * layers above rather than out of taste. A live third layer is the one thing this
	 * component cannot have: the backdrop is behind the textarea *because* the two are the
	 * same string at the same pixels, and a rendered preview is neither. Side by side is
	 * out for a different reason: the reading room sets prose at a measure, and half of
	 * `max-w-3xl` is narrower than that, so a two-column preview would misreport every
	 * line break and heading rhythm it exists to show, and at 390px there is no second
	 * column at all. So it is a **write/preview switch over one box**: the preview reads
	 * at the width the writing does, there is one thing on screen at a time, and the
	 * phone gets the same feature as the desktop instead of a degraded one.
	 *
	 * LOR-1594 (RD9) adds `inPlace`, the entry page's own writing state: no box around the
	 * text, the reading column's measure and type, a toolbar one row high (where the page
	 * draws the entry's links while reading), and a box that grows with the text, so the page
	 * keeps the only scrollbar and nothing moves when writing starts.
	 *
	 * The write layers are hidden rather than unmounted when the preview shows. Removing
	 * the textarea from the DOM would throw away the browser's own undo stack and the
	 * caret with it, so a round trip through the preview would quietly cost the writer
	 * their history.
	 *
	 * What renders the preview is `EntryProseWithSecrets`, the entry page's own body
	 * component, not a second renderer: same `renderMarkdown`, same `MentionTarget` set,
	 * same secret and GM-note fences with the same tags, and the same player-preview
	 * toggle. A preview that could disagree with the page would be worse than none, and
	 * the only way to be sure it cannot is for it to be the page's component.
	 */
	import { onDestroy, onMount, untrack, type Snippet } from 'svelte';
	import { decorateMarkdown, tintMarkdown } from './decorate';
	import type { Paused } from '#lib/pause.ts';
	import {
		buildNameIndex,
		linkableAt,
		linksAt,
		nameMarks,
		pausedAt,
		settleLinks,
		shiftOffsets,
		type MadeLink
	} from './live-links.ts';
	import FormattingToolbar, { type FormatCommand } from './FormattingToolbar.svelte';
	import MentionMenu from './MentionMenu.svelte';
	import MediaGallery from '../media/MediaGallery.svelte';
	import ImageWidthControl from './ImageWidthControl.svelte';
	import EntryProseWithSecrets from '../players/EntryProseWithSecrets.svelte';
	import RulesText from '../rules/RulesText.svelte';
	import { Segmented, type SegmentedOption } from '#lib/components/ui/segmented/index.ts';
	import {
		applyMentionSelection,
		findActiveTrigger,
		insertImage,
		insertLink,
		insertMentionTrigger,
		matchTargets,
		mentionMenuKeyAction,
		toggleLinePrefix,
		wrapSelection,
		type MentionMenuKey,
		type TextEdit
	} from './editorState';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { ImageWidthPercent } from '#lib/markdown.ts';
	// `MentionTarget` is imported by the module block above, whose scope this one sees.

	let {
		value = $bindable(''),
		targets,
		namesLoading = false,
		locale,
		imageInsert,
		preview,
		inPlace = false,
		selfSlug = null,
		onpause,
		tint,
		plain = false,
		label,
		actions
	}: {
		value: string;
		targets: MentionTarget[];
		/** `targets` is not yet the world's whole list, so no name is marked or linked. */
		namesLoading?: boolean;
		locale: Locale;
		/** Only the entry editor passes this (issue #253) - the works/node editor mounts
		 * this same component with no entity behind it, so the toolbar's image button
		 * stays hidden there rather than opening a picker with nothing to place. */
		imageInsert?: ImageInsertContext;
		/** Round twelve, Q4: present means this editor has a reading surface to agree
		 * with, and gains the write/preview switch. Absent means write only. */
		preview?: EditorPreviewContext;
		/** RD9: writing where reading happens, see this component's own comment. */
		inPlace?: boolean;
		/** The entry being written, which its own text does not link to (LOR-1254). */
		selfSlug?: string | null;
		/** LOR-1317: told what the GM paused on, and `null` when typing resumes. */
		onpause?: (paused: Paused | null) => void;
		/** LOR-1276: the ranges of the text to tint, asked again as it changes, so a sentence loses
		 * its mark the moment it says something else. Only the tint: the way to the two sentences
		 * is in the reading view. */
		tint?: (text: string) => readonly { start: number; end: number }[];
		/** LOR-2092: text that is not canon, a rules page: no mentions, no names marked or
		 * linked, and a preview that draws it as its own page does. */
		plain?: boolean;
		/** What the text box is called, where it is not an entry's body. */
		label?: string;
		/** Saving and leaving, in the row under the text, which then stays at the foot of the
		 * screen with them (LOR-2237). */
		actions?: Snippet;
	} = $props();
	let t = $derived(messages(locale));
	// A plain string because that is what `Segmented` binds: it is a group of native
	// radios, whose value is a string, and narrowing it to a union here would buy nothing
	// the one comparison below does not already give.
	let view = $state('write');
	const hasPreview = $derived(plain || preview !== undefined);
	let showPreview = $derived(hasPreview && view === 'preview');
	let viewOptions = $derived<SegmentedOption[]>([
		{ value: 'write', label: t.entry.editor.view.write },
		{ value: 'preview', label: t.entry.editor.view.preview }
	]);

	// T6, round fifteen (#433): the GM/player view used to live inside
	// `EntryProseWithSecrets`'s own box, a second switch two centimetres under this
	// one. It belongs here instead - it decides who the preview is for, not anything
	// about writing - so this component owns the state and passes it down as a
	// bindable prop; `EntryProseWithSecrets` still derives `playerPreview` from it,
	// unchanged. U8, round sixteen (#452), amends where it shows: there is nothing to
	// preview while writing, so the control (and the one-line sentence saying which
	// view is showing - this component owns that too now, see the preview box below)
	// draw only in preview mode. The bar's own height is allowed to differ between
	// write and preview now; that trade is U8's, not R9's box-height contract, which
	// is unaffected.
	let proseView = $state<'gm' | 'player'>('gm');
	let proseViewOptions = $derived<SegmentedOption[]>([
		{ value: 'gm', label: t.entry.prose.gmView },
		{ value: 'player', label: t.entry.prose.playersView }
	]);

	let textareaEl: HTMLTextAreaElement | undefined = $state();
	let backdropEl: HTMLDivElement | undefined = $state();
	let previewEl: HTMLDivElement | undefined = $state();
	let caret = $state(0);
	let dismissedTriggerStart = $state<number | null>(null);
	let highlightedIndex = $state(0);
	let imageDialogOpen = $state(false);
	// Captured when the toolbar button opens the dialog, not read again once it's open:
	// the dialog is modal (round thirteen R2, #377: the vendored Dialog, not a native
	// <dialog> anymore), so the textarea's own selection can't move underneath it while
	// the user is picking or generating an image.
	let pendingImageSelection = { start: 0, end: 0 };

	const names = $derived(buildNameIndex(targets));
	const marks = $derived(plain || namesLoading ? [] : nameMarks(value, names));
	let decorated = $derived(decorateMarkdown(value, targets, marks));
	let tinted = $derived(tintMarkdown(value, tint?.(value) ?? []));
	let tintEl: HTMLDivElement | undefined = $state();
	const hasMark = (kind: 'unknown' | 'ambiguous') => marks.some((mark) => mark.kind === kind);

	// LOR-1254 (B400): whether a finished name is linked as it is typed. The GM's own text is
	// what changes, so it can be turned off, and stays off on this device.
	const LINKING_KEY = 'canonry.linkNames';
	let linking = $state(true);
	onMount(() => {
		linking = !plain && localStorage.getItem(LINKING_KEY) !== 'off';
	});
	function setLinking(on: boolean): void {
		linking = on;
		localStorage.setItem(LINKING_KEY, on ? 'on' : 'off');
	}

	/** The last link made, for the reader who cannot see it appear. */
	let announced = $state('');
	/** The text as of the last input, the links made in it with where the caret stood, and where
	 * a link was taken back, which is not made again there. */
	let typedText: string | null = null;
	let made: MadeLink[] = [];
	let refused: number[] = [];
	/** Where each character typed while the names were still on their way stands in the text. */
	let unread: number[] = [];
	let composing = false;
	let writingLink = false;

	const PAUSE_MS = 2000;
	let pauseTimer: ReturnType<typeof setTimeout> | undefined;
	function waitForPause(): void {
		if (!onpause) return;
		clearTimeout(pauseTimer);
		onpause(null);
		pauseTimer = setTimeout(() => {
			if (composing || !textareaEl) return;
			onpause(pausedAt(textareaEl.value, textareaEl.selectionStart, names, marks));
		}, PAUSE_MS);
	}
	onDestroy(() => clearTimeout(pauseTimer));

	function handleInput(event: Event): void {
		trackCaret();
		if (writingLink || !textareaEl) return;
		const text = textareaEl.value;
		moveOffsets(text);
		const type = event instanceof InputEvent ? event.inputType : '';
		waitForPause();
		const settled = settleLinks(made, text, type === 'historyUndo');
		made = settled.made;
		refused.push(...settled.refused);
		const { caret } = settled;
		// The browser selects what an undo brought back: typing on would replace the name.
		if (caret !== null) setTimeout(() => textareaEl?.setSelectionRange(caret, caret));
		else if (!composing && /^insert(Text|LineBreak|Paragraph)$/.test(type)) linkFinished();
	}

	/** Carries the places the editor remembers over to `text`. */
	function moveOffsets(text: string): void {
		if (typedText !== null) {
			const shift = shiftOffsets(typedText, text);
			made = made.map((link) => ({ ...link, start: shift(link.start) }));
			refused = refused.map(shift);
			unread = unread.map(shift);
		}
		typedText = text;
	}

	/** Links the names the last character finished, each as an edit of its own, so that one undo
	 * takes one link back. */
	function linkFinished(): void {
		const area = textareaEl;
		if (!linking || !area || area.selectionStart !== area.selectionEnd) return;
		const caret = area.selectionStart;
		if (findActiveTrigger(area.value, caret)) return;
		if (namesLoading) {
			unread.push(caret - 1);
			return;
		}
		linkAt(area, caret, caret);
		settle(area);
	}

	/** Links the names the character before `at` finished, and answers where the caret is then. */
	function linkAt(area: HTMLTextAreaElement, at: number, caret: number): number {
		for (const { start, end } of linksAt(area.value, at, names, selfSlug).reverse()) {
			if (refused.includes(start)) continue;
			caret = link(area, start, area.value.slice(start, end), caret);
		}
		return caret;
	}

	// What was typed before the names arrived is linked as it would have been.
	$effect(() => {
		if (namesLoading) return;
		untrack(() => {
			const area = textareaEl;
			// An edit goes to the focused field, so only while the GM is still in this one.
			if (!area || unread.length === 0 || document.activeElement !== area) return;
			moveOffsets(area.value);
			let caret = area.selectionStart;
			// By index: each link made moves the places still to be read.
			for (let i = 0; i < unread.length; i += 1) caret = linkAt(area, unread[i]! + 1, caret);
			unread = [];
			settle(area);
		});
	});

	/** LOR-1257: the link to the entry just made from a name, where it stands in the text.
	 * Answers whether one was made. */
	export function linkName(name: string, sentence: string): boolean {
		const area = textareaEl;
		if (!area) return false;
		moveOffsets(area.value);
		const start = linkableAt(area.value, name, sentence);
		if (start === null) return false;
		area.focus({ preventScroll: true });
		link(area, start, name, area.selectionStart);
		settle(area);
		return area.value.startsWith(`[[${name}]]`, start);
	}

	/** Takes back the links the editor made to `name`, when the entry made from it is undone. */
	export function unlinkName(name: string): void {
		const area = textareaEl;
		if (!area) return;
		moveOffsets(area.value);
		let caret = area.selectionStart;
		const linked = made
			.filter((l) => l.words === name && area.value.startsWith(`[[${name}]]`, l.start))
			.sort((a, b) => b.start - a.start);
		if (linked.length === 0) return;
		area.focus({ preventScroll: true });
		for (const { start } of linked) {
			writingLink = true;
			area.setSelectionRange(start, start + name.length + 4);
			const done = document.execCommand('insertText', false, name);
			writingLink = false;
			if (!done) continue;
			made = made.flatMap((l) =>
				l.start === start ? [] : [l.start > start ? { ...l, start: l.start - 4 } : l]
			);
			refused = refused.map((at) => (at > start ? at - 4 : at));
			if (caret > start) caret = Math.max(start, caret - 4);
		}
		area.setSelectionRange(caret, caret);
		settle(area);
	}

	/** Brackets `words`, at `start`, keeping the caret where it was in the text, and answers where
	 * that is now. */
	function link(area: HTMLTextAreaElement, start: number, words: string, caret: number): number {
		writingLink = true;
		area.setSelectionRange(start, start + words.length);
		// The one way to edit a textarea that keeps the browser's undo. Where it is not
		// supported nothing is linked.
		const done = document.execCommand('insertText', false, `[[${words}]]`);
		writingLink = false;
		if (done) {
			made = made.map((l) => (l.start > start ? { ...l, start: l.start + 4 } : l));
			refused = refused.map((at) => (at > start ? at + 4 : at));
			unread = unread.map((at) => (at > start ? at + 4 : at));
			made.push({ start, words, caret: caret - start });
			if (caret > start) caret += 4;
			announced = t.entry.editor.names.linked(words);
		}
		area.setSelectionRange(caret, caret);
		return caret;
	}

	function settle(area: HTMLTextAreaElement): void {
		typedText = area.value;
		value = area.value;
		trackCaret();
	}

	function handleCompositionEnd(): void {
		composing = false;
		typedText = textareaEl?.value ?? null;
		waitForPause();
		linkFinished();
	}
	let trigger = $derived(findActiveTrigger(value, caret));
	let menuOpen = $derived(!plain && trigger !== null && trigger.start !== dismissedTriggerStart);
	let matches = $derived(trigger ? matchTargets(targets, trigger.query) : []);
	// Clamped rather than trusted directly: the list can shrink as a query narrows, and a
	// stale index from a longer list must not point past the end of a shorter one.
	let effectiveHighlight = $derived(Math.min(highlightedIndex, Math.max(0, matches.length - 1)));

	// A fresh trigger, or a narrower query on the same one, always starts the highlight
	// back at the top match, so Enter works immediately without arrowing first - the same
	// convention autocomplete menus elsewhere already use.
	$effect(() => {
		if (trigger) highlightedIndex = 0;
	});

	// R9, round thirteen (#384): a floor both modes share, so a short entry does not move the
	// box under the switch that just changed it. In place, the decorated backdrop is in the flow
	// and gives the box its height, and the textarea covers it.
	const editorBoxClasses = $derived(
		inPlace
			? 'min-h-48 w-full max-w-entry whitespace-pre-wrap break-words font-serif text-entry'
			: 'h-full min-h-96 w-full resize-y whitespace-pre-wrap break-words px-4 py-3 font-serif text-prose'
	);

	/** Puts the caret in the text without moving the page. */
	export function focus(): void {
		textareaEl?.focus({ preventScroll: true });
	}

	function applyEdit(edit: TextEdit): void {
		moveOffsets(edit.source);
		value = edit.source;
		caret = edit.selectionStart;
		// `value = ...` above rewrites the textarea's DOM value, which resets its caret to
		// the end; restore the real selection once that write has landed.
		queueMicrotask(() => {
			textareaEl?.focus();
			textareaEl?.setSelectionRange(edit.selectionStart, edit.selectionEnd);
		});
	}

	function currentSelection(): { start: number; end: number } {
		return {
			start: textareaEl?.selectionStart ?? value.length,
			end: textareaEl?.selectionEnd ?? value.length
		};
	}

	function runCommand(command: FormatCommand): void {
		const { start, end } = currentSelection();
		if (command === 'bold') applyEdit(wrapSelection(value, start, end, '**'));
		else if (command === 'italic') applyEdit(wrapSelection(value, start, end, '*'));
		else if (command === 'heading') applyEdit(toggleLinePrefix(value, start, end, '## '));
		else if (command === 'list') applyEdit(toggleLinePrefix(value, start, end, '- '));
		else if (command === 'quote') applyEdit(toggleLinePrefix(value, start, end, '> '));
		else if (command === 'link') applyEdit(insertLink(value, start, end));
		else if (command === 'image') {
			pendingImageSelection = { start, end };
			imageDialogOpen = true;
		} else applyEdit(insertMentionTrigger(value, start, end));
	}

	/** Passed to `MediaGallery` as `onPick` (issue #385): the gallery, in pick mode,
	 * already resolved which asset - existing, uploaded, or freshly generated and
	 * attached - and handed back the URL to write, plus the width the GM chose there
	 * (#384) - this just runs both through the same `applyEdit` every other command
	 * uses. */
	function insertImageAtSelection(url: string, widthPercent: ImageWidthPercent): void {
		applyEdit(
			insertImage(value, pendingImageSelection.start, pendingImageSelection.end, url, widthPercent)
		);
	}

	function selectMention(target: MentionTarget): void {
		if (!trigger) return;
		applyEdit(applyMentionSelection(value, trigger, caret, target));
	}

	function trackCaret(): void {
		caret = textareaEl?.selectionStart ?? value.length;
	}

	function syncScroll(): void {
		if (backdropEl && textareaEl) {
			backdropEl.scrollTop = textareaEl.scrollTop;
			backdropEl.scrollLeft = textareaEl.scrollLeft;
			if (tintEl) tintEl.scrollTop = textareaEl.scrollTop;
		}
	}

	const MENTION_MENU_KEYS: MentionMenuKey[] = ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'];

	function isMentionMenuKey(key: string): key is MentionMenuKey {
		return (MENTION_MENU_KEYS as string[]).includes(key);
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (!menuOpen || !trigger || !isMentionMenuKey(event.key)) return;

		const action = mentionMenuKeyAction(event.key, effectiveHighlight, matches.length);
		if (action.type === 'ignore') return;
		// Enter and Tab keep their ordinary behaviour (a newline, leaving the field) the
		// rest of the time; only intercepted while a mention is actually being resolved.
		event.preventDefault();

		if (action.type === 'move') {
			highlightedIndex = action.index;
		} else if (action.type === 'accept') {
			const target = matches[action.index];
			if (target) selectMention(target);
		} else {
			dismissedTriggerStart = trigger.start;
		}
	}
</script>

<div>
	<!-- One bar over the box, holding the formatting toolbar at one end and, where there
	     is a reading surface to agree with, the write/preview switch at the other. In place it
	     is one row, the icons scrolling sideways on a narrow screen rather than wrapping, so it
	     stands exactly where the reading view's row of links does. -->
	<div
		class={inPlace
			? 'sticky top-0 z-10 mb-6 flex h-11 items-center justify-between gap-2 bg-panel'
			: 'flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-t-lg border-[1.5px] border-b-0 border-edge bg-panel-2 p-1.5'}
	>
		<div class={inPlace ? 'relative min-w-0 overflow-x-auto' : undefined}>
			<FormattingToolbar
				onCommand={runCommand}
				{locale}
				imageInsertEnabled={!!imageInsert}
				mentions={!plain}
				disabled={showPreview}
			/>
		</div>
		{#if preview && showPreview}
			<!-- U8, round sixteen (#452): the GM/player view control now draws only while
			     the preview itself is showing - there is nothing to preview while writing,
			     so a control that only affects the preview has no reason to occupy this
			     row in write mode. It still sits beside the write/preview switch below,
			     the one that governs whether it is shown at all. -->
			<Segmented
				name="editor-view-gm"
				bind:value={proseView}
				options={proseViewOptions}
				ariaLabel={t.entry.prose.viewAriaLabel}
				class="shrink-0"
			/>
		{/if}
		{#if hasPreview}
			<!-- O4 = B: a binary state gets a segmented control, and this one is a view
			     switch rather than a field, so it deliberately sits outside the entry
			     form (see the edit route's own comment) and posts nothing. -->
			<Segmented
				name="editor-view"
				bind:value={view}
				options={viewOptions}
				ariaLabel={t.entry.editor.view.ariaLabel}
				class="shrink-0"
			/>
		{/if}
	</div>

	<div
		class={[
			'relative',
			!inPlace && 'overflow-hidden rounded-b-lg border-[1.5px] border-edge bg-field',
			showPreview && 'hidden'
		]}
	>
		{#if tinted}
			<!-- The same text in the same box, seen only for its tints, under the text itself. -->
			<div
				bind:this={tintEl}
				class={[
					editorBoxClasses,
					'pointer-events-none absolute inset-0 overflow-hidden text-transparent select-none'
				]}
				aria-hidden="true"
			>
				<!-- eslint-disable-next-line svelte/no-at-html-tags -- decorate.ts escapes raw text -->
				{@html tinted}
			</div>
		{/if}
		<div
			bind:this={backdropEl}
			class={[
				editorBoxClasses,
				// In place it is the text of the page, so it has the page's ink.
				'pointer-events-none select-none',
				inPlace ? 'text-ink' : 'text-ink-2',
				inPlace ? 'relative' : 'absolute inset-0 overflow-auto'
			]}
			aria-hidden="true"
		>
			<!-- The zero-width space keeps the line a trailing newline opens. -->
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- decorate.ts escapes raw text -->
			{@html decorated}&#8203;
		</div>
		<!-- #147: this textarea stays native. Its text is transparent on purpose - the
			decorated backdrop behind it is the visible surface, and the two are aligned
			pixel for pixel by sharing editorBoxClasses; a shadcn Textarea's own border,
			background and padding would break that alignment and double the chrome. -->
		<textarea
			bind:this={textareaEl}
			bind:value
			class={[
				editorBoxClasses,
				'bg-transparent text-transparent caret-ink outline-none',
				inPlace ? 'absolute inset-0 h-full resize-none overflow-hidden' : 'relative'
			]}
			spellcheck="false"
			aria-label={label ?? t.entry.editor.bodyAriaLabel}
			oninput={handleInput}
			onbeforeinput={() => (typedText ??= textareaEl?.value ?? null)}
			oncompositionstart={() => (composing = true)}
			oncompositionend={handleCompositionEnd}
			onkeyup={trackCaret}
			onclick={trackCaret}
			onscroll={syncScroll}
			onkeydown={handleKeydown}></textarea>
	</div>

	<!-- What goes with the text: whether names link, what the marks under them mean, and, where
	     the page gives them, the ways to save and to leave. Only the switch and those ways stay at
	     the foot of the screen: the row has to be low enough to leave the line being typed in
	     sight. -->
	{#snippet autolink()}
		{#if !plain}
			<label class="flex min-h-6 items-center gap-2">
				<input
					type="checkbox"
					class="size-4 accent-ink"
					checked={linking}
					onchange={(event) => setLinking(event.currentTarget.checked)}
				/>
				{t.entry.editor.names.linkAsYouType}
			</label>
		{/if}
	{/snippet}
	{#snippet legends()}
		{#if hasMark('unknown')}
			<p>
				<span class="name-unknown">{t.entry.editor.names.sample}</span>
				{t.entry.editor.names.unknown}
			</p>
		{/if}
		{#if hasMark('ambiguous')}
			<p>
				<span class="name-ambiguous">{t.entry.editor.names.sample}</span>
				{t.entry.editor.names.ambiguous}
			</p>
		{/if}
	{/snippet}
	{#if actions}
		{#if !showPreview && (hasMark('unknown') || hasMark('ambiguous'))}
			<div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-meta text-muted">
				{@render legends()}
			</div>
		{/if}
		<div
			class="sticky bottom-0 z-10 mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-panel py-3 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-3 before:bg-linear-to-t before:from-panel before:content-['']"
			data-save-bar
		>
			<div class="text-meta text-muted">
				{#if !showPreview}{@render autolink()}{/if}
			</div>
			<div class="ml-auto flex items-center gap-2">{@render actions()}</div>
		</div>
	{:else if !showPreview}
		<div
			class={[
				'mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-meta text-muted',
				inPlace && 'max-w-entry'
			]}
		>
			{@render autolink()}
			{@render legends()}
		</div>
	{/if}
	{#if !showPreview}
		<p class="sr-only" role="status">{announced}</p>
	{/if}

	{#if !showPreview && menuOpen && trigger}
		<!-- Above the page's own save bar. -->
		<div class={inPlace ? 'sticky bottom-28 z-20 max-w-entry' : undefined}>
			<MentionMenu
				query={trigger.query}
				{matches}
				highlightedIndex={effectiveHighlight}
				onSelect={selectMention}
				{locale}
			/>
		</div>
	{/if}

	{#if showPreview}
		<!-- `min-h-96` is the writing box's own floor (R9, #384), so switching does not
		     make the page jump under the switch that caused it. `[&_img]:max-h-64
		     [&_img]:object-contain` is the other half of that fix: a portrait, at any
		     chosen width, cannot grow the box past a sane cap here - the real entry page
		     carries neither rule, only this preview does. `relative` is
		     `ImageWidthControl`'s positioning context, the same contract
		     `MentionPreview.svelte` already relies on inside `EntryProseWithSecrets`. -->
		<div
			bind:this={previewEl}
			class={[
				'relative [&_img]:max-h-64 [&_img]:object-contain',
				inPlace ? 'min-h-48' : 'min-h-96',
				!inPlace && 'rounded-b-lg border-[1.5px] border-edge bg-field px-4 py-3'
			]}
			role="region"
			aria-label={t.entry.editor.view.previewAriaLabel}
		>
			{#if value.trim() && !preview}
				<RulesText body={value} {locale} />
			{:else if value.trim() && preview}
				<EntryProseWithSecrets
					writing
					body={value}
					universeSlug={preview.universeSlug}
					mentionTargets={targets}
					publicMentionTargets={preview.publicMentionTargets}
					{locale}
					bind:view={proseView}
					showViewControl={false}
				/>
				<ImageWidthControl container={previewEl ?? null} {value} {locale} onApply={applyEdit} />
			{:else}
				<p class="text-body text-muted">{t.entry.editor.view.previewEmpty}</p>
			{/if}
			<!-- U4/U8, round sixteen (#452): this component draws the GM/player control above, so
			     it prints the one sentence that says which view this is (guardrail 5). Under the
			     text, so the preview starts where the writing does. -->
			{#if preview}
				<p class="mt-3 text-meta text-muted">
					{proseView === 'player'
						? t.entry.prose.playerPreviewActive
						: t.entry.prose.gmViewDescription}
				</p>
			{/if}
		</div>
	{/if}

	{#if imageInsert}
		<MediaGallery
			bind:open={imageDialogOpen}
			data={{
				universeSlug: imageInsert.universeSlug,
				entitySlug: imageInsert.entitySlug,
				entityName: imageInsert.entityName,
				entityType: imageInsert.entityType,
				assets: imageInsert.assets,
				aiEnabled: imageInsert.aiEnabled,
				hasImageStyle: imageInsert.hasImageStyle
			}}
			scene={imageInsert.scene}
			onPick={insertImageAtSelection}
			{locale}
		/>
	{/if}
</div>
