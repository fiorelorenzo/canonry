<script lang="ts" module>
	import type { ImagePickerData } from '../media/ImagePicker.svelte';

	/** What the editor's own image button needs to open `ImagePicker.svelte`
	 * (#253, #385). An editor with no entity behind it passes none, and shows no button. */
	export interface ImageInsertContext {
		universeSlug: string;
		entitySlug: string;
		assets: ImagePickerData['assets'];
		aiEnabled: boolean;
		hasImageStyle: boolean;
		picture: ImagePickerData['picture'];
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	/**
	 * The editor (B2 = C, G4 = A, LOR-2264): the text stays Markdown, and it is drawn as it will
	 * read while it is typed (`live-editor.ts`): names as chips, a hidden passage as a block, a
	 * table as a table. One quiet toolbar sticks over it. The same editor writes an entry, a new
	 * one, a rules page and a scene.
	 */
	import { onMount, tick, untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import { MAX_IMAGE_UPLOAD_BYTES, MAX_IMAGE_UPLOAD_MB } from '#lib/upload-limits.ts';
	import { refusalSentence } from '#lib/utils/refusal.ts';
	import { SvelteMap } from 'svelte/reactivity';
	import type { EditorView, ViewUpdate } from '@codemirror/view';
	import { Popover } from 'bits-ui';
	import LinkIcon from '@lucide/svelte/icons/link';
	import { mentionKey } from '@canonry/lang';
	import type { KindedTarget } from '#lib/markdown.ts';
	import type { ImageWidthPercent } from '#lib/markdown.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';
	import ImagePicker from '../media/ImagePicker.svelte';
	import FormattingToolbar, { type FormatCommand } from './FormattingToolbar.svelte';
	import MentionMenu from './MentionMenu.svelte';
	import {
		hiddenBlockAt,
		imageEdit,
		linkEdit,
		linkRange,
		picturesHidden,
		tableEdit,
		toggleBlock,
		toggleHidden,
		touchesHidden
	} from './editor-doc.ts';
	import {
		findActiveTrigger,
		matchTargets,
		mentionMenuKeyAction,
		type MentionMenuKey,
		type MentionTrigger
	} from './editorState.ts';
	import type * as Live from './live-editor.ts';
	import type { EditorContext } from './live-editor.ts';
	import {
		buildNameIndex,
		linkableAt,
		linksAt,
		nameMarks,
		type PressedName
	} from './live-links.ts';

	let {
		value = $bindable(''),
		targets,
		namesLoading = false,
		locale,
		imageInsert,
		room = false,
		selfSlug = null,
		ended = new Set<string>(),
		refused: notEntries = new Set<string>(),
		choice,
		linking = $bindable(true),
		ambiguous = $bindable(false),
		tint,
		plain = false,
		label
	}: {
		value: string;
		targets: KindedTarget[];
		/** `targets` is not yet the world's whole list, so no name is marked or linked. */
		namesLoading?: boolean;
		locale: Locale;
		imageInsert?: ImageInsertContext;
		/** In the writing room: no box, the reading measure, the toolbar under the top bar. */
		room?: boolean;
		/** The entry being written, which its own text does not link to (LOR-1254). */
		selfSlug?: string | null;
		/** Slugs of the entries that are over, underlined where they are named. */
		ended?: ReadonlySet<string>;
		/** Names the GM has said are no entries, lower case: not underlined. */
		refused?: ReadonlySet<string>;
		/** What pressing an underlined name opens. */
		choice?: Snippet<[PressedName, () => void]>;
		/** Whether a finished name is linked as it is typed. */
		linking?: boolean;
		/** Set while the text holds a name two entries go by. */
		ambiguous?: boolean;
		/** LOR-1276: the sentences something does not add up in. */
		tint?: (text: string) => readonly { start: number; end: number }[];
		/** LOR-2092: text that is not canon, a rules page: no names marked or linked. */
		plain?: boolean;
		/** What the text box is called. */
		label?: string;
	} = $props();
	const all = $derived(messages(locale));
	const t = $derived(all.entry);
	const uid = $props.id();

	const names = $derived(buildNameIndex(targets));
	const mentions = $derived.by(() => {
		const map = new SvelteMap<string, KindedTarget>();
		// A name wins over another entry's alias, and the first listed over the rest.
		for (const target of targets) {
			const key = mentionKey(target.name);
			if (!map.has(key)) map.set(key, target);
		}
		for (const target of targets) {
			for (const alias of target.aliases) {
				const key = mentionKey(alias.text);
				if (!map.has(key)) map.set(key, target);
			}
		}
		return map;
	});
	const context = $derived<EditorContext>({
		plain,
		names: plain || namesLoading ? null : names,
		mentions,
		tint,
		ended,
		refused: notEntries,
		words: {
			...t.editor,
			width: t.editor.imageWidth.ariaLabel,
			widths: [t.editor.imageWidth.third, t.editor.imageWidth.twoThirds, t.editor.imageWidth.full]
		}
	});

	let view: EditorView | undefined;
	/** CodeMirror and what draws with it, loaded when the first editor opens. */
	let cm: typeof Live;
	let notLoaded = $state(false);
	/** The last thing the GM did to move about was a Tab, not a press. */
	let tabbing = $state(false);
	let host: HTMLDivElement | undefined = $state();
	let wrapper: HTMLDivElement | undefined = $state();
	let toolbar: HTMLDivElement | undefined = $state();
	let mounted = $state(false);
	let pressed = $state({ heading: false, list: false, hide: false });
	/** Which marks the text has, for the words under it that say what they mean. */
	let marked = $state({ unknown: false });

	// ------------------------------------------------------------------ linking names

	// LOR-1254 (B400): whether a finished name is linked as it is typed. The GM's own text is what
	// changes, so it can be turned off, and stays off on this device.
	const LINKING_KEY = 'canonry.linkNames';
	export function setLinking(on: boolean): void {
		linking = on;
		localStorage.setItem(LINKING_KEY, on ? 'on' : 'off');
	}
	/** The last link made, for the reader who cannot see it appear. */
	let announced = $state('');
	/** The links made here, and where one was taken back, which is not made again. */
	let made: { start: number; words: string }[] = [];
	let refused: number[] = [];
	/** Where each character typed while the names were on their way stands. */
	let unread: number[] = [];

	/** Brackets the names the character before `at` finished, each as its own undo step. */
	function linkAt(editor: EditorView, at: number): void {
		const found = linksAt(editor.state.doc.toString(), at, names, selfSlug);
		for (const { start, end } of found.reverse()) {
			if (refused.includes(start)) continue;
			const words = editor.state.sliceDoc(start, end);
			editor.dispatch({
				changes: [
					{ from: start, insert: '[[' },
					{ from: end, insert: ']]' }
				],
				userEvent: 'input.link',
				annotations: cm.isolateHistory.of('full')
			});
			made.push({ start, words });
			announced = t.editor.names.linked(words);
		}
	}

	function linkFinished(): void {
		const editor = view;
		if (!editor || !linking || plain || editor.composing) return;
		const { main } = editor.state.selection;
		if (!main.empty || findActiveTrigger(editor.state.doc.toString(), main.head)) return;
		if (namesLoading) unread.push(main.head - 1);
		else linkAt(editor, main.head);
	}

	// What was typed before the names arrived is linked as it would have been.
	$effect(() => {
		if (namesLoading || !mounted) return;
		untrack(() => {
			// By index: each link made moves the places still to be read.
			for (let i = 0; i < unread.length; i += 1) linkAt(view!, unread[i]! + 1);
			unread = [];
		});
	});

	/** LOR-1257: the link to the entry just made from a name, where it stands in the text.
	 * Answers whether one was made. */
	export function linkName(name: string, sentence: string): boolean {
		if (!view) return false;
		const start = linkableAt(view.state.doc.toString(), name, sentence);
		if (start === null) return false;
		view.dispatch({
			changes: [
				{ from: start, insert: '[[' },
				{ from: start + name.length, insert: ']]' }
			],
			userEvent: 'input.link',
			annotations: cm.isolateHistory.of('full')
		});
		made.push({ start, words: name });
		announced = t.editor.names.linked(name);
		view.focus();
		return true;
	}

	/** Takes back the links the editor made to `name`, when the entry made from it is undone. */
	export function unlinkName(name: string): void {
		if (!view) return;
		const linked = made.filter(
			(link) =>
				link.words === name &&
				view!.state.sliceDoc(link.start, link.start + name.length + 4) === `[[${name}]]`
		);
		if (linked.length === 0) return;
		made = made.filter((link) => !linked.includes(link));
		view.dispatch({
			changes: linked.flatMap(({ start }) => [
				{ from: start, to: start + 2 },
				{ from: start + name.length + 2, to: start + name.length + 4 }
			]),
			userEvent: 'delete.unlink'
		});
	}

	/** The focus was asked for before the editor was there. */
	let wanted = false;

	/** Puts the caret in the text without moving the page. */
	export function focus(): void {
		if (view) view.focus();
		else wanted = true;
	}

	// ------------------------------------------------------------------ pressing a name

	let pressedName = $state.raw<{ found: PressedName; at: string } | null>(null);

	/** Opened by a key, the choice takes the focus; a press leaves the caret in the text. */
	function openName(editor: EditorView, position: number, byKey = false): boolean {
		if (!choice) return false;
		const text = editor.state.doc.toString();
		const found = cm
			.pressedIn(text, context)
			.find(({ start, end }) => position >= start && position <= end);
		const coords = found && editor.coordsAtPos(found.start);
		const box = wrapper?.getBoundingClientRect();
		if (!found || !coords || !box) return false;
		const left = Math.max(0, Math.min(coords.left - box.left, box.width - 320));
		const height = window.visualViewport?.height ?? window.innerHeight;
		const where =
			coords.bottom + 260 < height
				? `top: ${coords.bottom - box.top + 6}px`
				: `bottom: ${box.bottom - coords.top + 6}px`;
		pressedName = { found, at: `left: ${left}px; ${where}` };
		if (byKey) {
			void tick().then(() => {
				const box = wrapper?.querySelector<HTMLElement>('[role="dialog"]');
				(box?.querySelector<HTMLElement>('select, button, a') ?? box)?.focus();
			});
		}
		return true;
	}

	function closeName(): void {
		pressedName = null;
		view?.focus();
	}

	// ------------------------------------------------------------------ the mention menu

	let trigger = $state.raw<MentionTrigger | null>(null);
	let dismissed = $state<number | null>(null);
	let highlighted = $state(0);
	let menuAt = $state('');
	const menuOpen = $derived(!plain && trigger !== null && trigger.start !== dismissed);
	const matches = $derived(trigger ? matchTargets(targets, trigger.query) : []);
	// The list shrinks as the query narrows: a stale index must not point past its end.
	const effective = $derived(Math.min(highlighted, Math.max(0, matches.length - 1)));

	function pick(target: KindedTarget): void {
		if (!view || !trigger) return;
		const insert = `[[${target.name}]]`;
		view.dispatch({
			changes: { from: trigger.start, to: view.state.selection.main.head, insert },
			selection: { anchor: trigger.start + insert.length },
			userEvent: 'input.complete'
		});
		view.focus();
	}

	function menuKey(key: MentionMenuKey): boolean {
		if (!menuOpen || !trigger) return false;
		const action = mentionMenuKeyAction(key, effective, matches.length);
		if (action.type === 'ignore') return false;
		if (action.type === 'move') highlighted = action.index;
		else if (action.type === 'accept') {
			const target = matches[action.index];
			if (target) pick(target);
		} else dismissed = trigger.start;
		return true;
	}

	/** Places the menu under the trigger, or over it where the window ends. */
	function placeMenu(editor: EditorView, at: number): void {
		editor.requestMeasure({
			key: uid,
			read: () => ({ at: editor.coordsAtPos(at), box: wrapper?.getBoundingClientRect() }),
			write: ({ at: coords, box }) => {
				if (!coords || !box) return;
				const height = window.visualViewport?.height ?? window.innerHeight;
				const left = Math.max(0, Math.min(coords.left - box.left, box.width - 320));
				// Over the line it hangs from its foot, whatever its height.
				const where =
					coords.bottom + 240 < height
						? `top: ${coords.bottom - box.top + 4}px`
						: `bottom: ${box.bottom - coords.top + 4}px`;
				menuAt = `left: ${left}px; ${where}`;
			}
		});
	}

	$effect(() => {
		const content = view?.contentDOM;
		if (!content) return;
		if (menuOpen && matches.length > 0) {
			content.setAttribute('aria-controls', `${uid}-menu`);
			content.setAttribute('aria-activedescendant', `${uid}-menu-${effective}`);
		} else {
			content.removeAttribute('aria-controls');
			content.removeAttribute('aria-activedescendant');
		}
	});

	// ------------------------------------------------------------------ the link form

	let linkOpen = $state(false);
	let linkWords = $state('');
	let linkTarget = $state('');
	let linkInput: HTMLInputElement | undefined = $state();

	function openLink(open: boolean): void {
		linkOpen = open;
		if (!open || !view) return;
		const { main } = view.state.selection;
		const range = linkRange(view.state.doc.toString(), main.from, main.to);
		linkWords = view.state.sliceDoc(range.from, range.to);
		linkTarget = '';
	}

	function addLink(event: SubmitEvent): void {
		event.preventDefault();
		event.stopPropagation();
		if (!view || !linkTarget.trim()) return;
		const { from, to } = view.state.selection.main;
		const byName = new Map([...mentions].map(([key, target]) => [key, target.name]));
		cm.applyEdit(
			view,
			linkEdit(
				view.state.doc.toString(),
				from,
				to,
				linkWords,
				linkTarget,
				plain ? new Map() : byName
			),
			'input'
		);
		linkOpen = false;
		view.focus();
	}

	// ------------------------------------------------------------------ the toolbar

	let imageDialogOpen = $state(false);
	let imageAt = { from: 0, to: 0 };
	/** The pictures the entry had when the picker opened: any other was added from it. */
	let had = new Set<string>();

	function runCommand(command: FormatCommand): void {
		const editor = view;
		if (!editor) return;
		const text = editor.state.doc.toString();
		const { from, to } = editor.state.selection.main;
		if (command === 'undo') cm.undo(editor);
		else if (command === 'redo') cm.redo(editor);
		else if (command === 'bold') cm.inline(editor, '**');
		else if (command === 'italic') cm.inline(editor, '*');
		else if (command === 'heading' || command === 'list') {
			cm.applyEdit(editor, toggleBlock(text, from, to, command), 'input.format');
		} else if (command === 'hide') {
			cm.applyEdit(editor, toggleHidden(text, from, to), 'input.hide');
		} else if (command === 'table') {
			const edit = tableEdit(text, to, ['', '']);
			cm.applyEdit(editor, edit, 'input.table');
			// The new table's first cell takes the caret.
			requestAnimationFrame(() => {
				const tables = editor.dom.querySelectorAll<HTMLElement>('.cm-table');
				const table = [...tables].find((each) => editor.posAtDOM(each) === edit.at);
				table?.querySelector<HTMLElement>('[data-cell="1:0"]')?.focus();
			});
			return;
		} else if (command === 'image') {
			imageAt = { from, to };
			had = new Set(imageInsert?.assets.map((asset) => asset.id));
			imageDialogOpen = true;
			return;
		}
		editor.focus();
	}

	/** The gallery, in pick mode, answers with the picture's address and its width (#384). */
	async function insertImageAtSelection(url: string, width: ImageWidthPercent): Promise<void> {
		if (!view) return;
		const { from, to } = imageAt;
		const id = url.split('/').pop()!;
		// A picture added for a hidden passage is not the players' (guardrail 6). One the entry
		// already had keeps what the GM chose for it.
		if (!had.has(id) && touchesHidden(view.state.doc.toString(), from, to)) {
			if (!(await holdBack(id))) return void toast(t.editor.pictureNotHidden);
		}
		if (!view) return void toast(t.editor.pictureNotPlaced);
		const text = view.state.doc.toString();
		cm.applyEdit(view, imageEdit(text, from, to, url, width), 'input.image');
		view.focus();
	}

	// ------------------------------------------------------------------ pictures pasted in

	const mediaBase = () =>
		resolve(`w/${imageInsert!.universeSlug}/e/${imageInsert!.entitySlug}/media`);

	/** Keeps a picture from the players, or says it could not. */
	async function holdBack(mediaAssetId: string): Promise<boolean> {
		const answer = await fetch(`${mediaBase()}/publish`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ mediaAssetId, gmOnly: true })
		}).catch(() => null);
		return answer?.ok === true;
	}

	/** The pictures of a passage just hidden are only the GM's too, and the GM is told. */
	async function holdBackAll(ids: string[]): Promise<void> {
		const held = await Promise.all(ids.map(holdBack));
		toast(held.every(Boolean) ? t.editor.picturesNowHidden : t.editor.pictureStillShown);
	}

	let pictures = 0;

	/** Uploads pasted or dropped pictures and puts them where they arrived, however the text has
	 * moved on by then; one for a hidden passage is kept from the players. */
	async function takePictures(files: File[], left: number): Promise<void> {
		if (!imageInsert) {
			toast(plain ? t.editor.picturesNotHere : t.editor.picturesLater);
			return;
		}
		if (left > 0) toast(t.editor.picturesLeft);
		if (files.length === 0 || !view) return;
		// Taken now, before anything is awaited: the selection is where they arrived.
		const place = ++pictures;
		const { from, to } = view.state.selection.main;
		view.dispatch({ effects: cm.holdPlace.of({ id: place, from, to }) });
		const media = mediaBase();
		for (const file of files) {
			if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
				toast(t.media.upload.tooLarge(MAX_IMAGE_UPLOAD_MB));
				continue;
			}
			const held = view?.state.field(cm.heldPlaces).get(place)?.hidden === true;
			const body = new FormData();
			body.set('file', file);
			if (held) body.set('gmOnly', 'true');
			const answer = await fetch(`${media}/upload`, { method: 'POST', body }).catch(() => null);
			if (!answer?.ok) {
				toast(
					answer
						? await refusalSentence(
								answer,
								t.media.upload.genericUploadFailedWithStatus(answer.status)
							)
						: t.media.upload.genericUploadFailed
				);
				continue;
			}
			const { id } = (await answer.json()) as { id: string };
			const url = `${media}/${id}`;
			// Its place may have been hidden while it was on its way.
			if (view && !held && cm.pictureSpec(view.state, place, url).hidden) {
				if (!(await holdBack(id))) {
					toast(t.editor.pictureNotHidden);
					continue;
				}
			}
			if (!view) {
				toast(t.editor.pictureNotPlaced);
				continue;
			}
			const { spec, after } = cm.pictureSpec(view.state, place, url);
			view.dispatch(spec);
			view.dispatch({ effects: cm.holdPlace.of({ id: place, from: after, to: after }) });
			void refreshAll();
		}
	}

	// ------------------------------------------------------------------ the editor

	/** Carries the places the editor remembers over a change of the text. */
	function follow(update: ViewUpdate): void {
		const { changes, state } = update;
		refused = refused.map((at) => changes.mapPos(at));
		unread = unread.map((at) => changes.mapPos(at));
		made = made.flatMap((link) => {
			const start = changes.mapPos(link.start);
			if (state.sliceDoc(start, start + link.words.length + 4) === `[[${link.words}]]`) {
				return [{ ...link, start }];
			}
			// Brackets taken away with the words still there: not made again.
			if (state.sliceDoc(start, start + link.words.length + 2).includes(link.words)) {
				refused.push(start);
			}
			return [];
		});
	}

	function read(editor: EditorView): void {
		const text = editor.state.doc.toString();
		const { head, from, to } = editor.state.selection.main;
		const line = editor.state.doc.lineAt(head).text;
		pressed = {
			heading: /^#{1,6}\s/.test(line),
			list: /^\s*[-*+]\s/.test(line),
			hide: hiddenBlockAt(text, from, to) !== undefined
		};
		const marks = context.names ? nameMarks(text, context.names) : [];
		marked = { unknown: marks.some((mark) => mark.kind === 'unknown') };
		ambiguous = marks.some((mark) => mark.kind === 'ambiguous');
		const next = findActiveTrigger(text, head);
		if (next?.query !== trigger?.query || next?.start !== trigger?.start) highlighted = 0;
		trigger = next;
		if (next && next.start !== dismissed) placeMenu(editor, next.start);
	}

	/** Makes the editor over `host`. Answers how to take it down. */
	function start(): () => void {
		const { EditorState, EditorView, editorExtensions } = cm;
		const editor = new EditorView({
			parent: host!,
			state: EditorState.create({
				doc: value.replace(/\r\n?/g, '\n'),
				extensions: [
					editorExtensions({
						context,
						label: label ?? t.editor.bodyAriaLabel,
						placeholder: t.editor.placeholder,
						keys: [
							...(['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'] as const).map((key) => ({
								key,
								run: () => {
									if (key === 'Escape' && pressedName) {
										closeName();
										return true;
									}
									return menuKey(key);
								}
							})),
							// The underlined name under the caret, for a keyboard (`SHORTCUTS` `name`).
							{
								key: 'Alt-Enter',
								run: (editor) => openName(editor, editor.state.selection.main.head, true)
							}
						],
						scrollTop: () => (toolbar?.offsetHeight ?? 0) + 8,
						onPictures: (files, left) => void takePictures(files, left)
					}),
					EditorView.updateListener.of((update) => {
						if (update.docChanged) {
							// However a picture came to be hidden: the command, a move, a paste.
							const own = ['input.replace', 'input.image', 'undo', 'redo'];
							if (
								imageInsert &&
								!update.transactions.some((tr) => own.some((event) => tr.isUserEvent(event)))
							) {
								const ids = picturesHidden(
									update.startState.doc.toString(),
									update.state.doc.toString()
								);
								if (ids.length > 0) void holdBackAll(ids);
							}
							follow(update);
							value = update.state.doc.toString();
							pressedName = null;
						}
						if (update.docChanged || update.selectionSet) read(update.view);
						const typed = update.transactions.some(
							(tr) => tr.isUserEvent('input.type') || tr.isUserEvent('input.linebreak')
						);
						const entered = update.transactions.some((tr) => tr.isUserEvent('input'));
						// A link is a change of its own, made once this one is done.
						if (typed || (entered && update.docChanged)) queueMicrotask(linkFinished);
					}),
					EditorView.domEventHandlers({
						compositionend: () => {
							setTimeout(linkFinished);
						},
						click: (event, editor) => {
							const name = (event.target as Element).closest('.name-unknown, .name-ended');
							if (name) openName(editor, editor.posAtDOM(name));
							else pressedName = null;
						}
					})
				]
			})
		});
		view = editor;
		mounted = true;
		read(editor);
		// A keyboard opening makes the room shorter: the line being typed comes back into sight.
		const reveal = () =>
			requestAnimationFrame(() => {
				if (!editor.hasFocus) return;
				const at = editor.state.selection.main.head;
				editor.dispatch({ effects: EditorView.scrollIntoView(at, { y: 'nearest' }) });
			});
		window.visualViewport?.addEventListener('resize', reveal);
		return () => {
			window.visualViewport?.removeEventListener('resize', reveal);
			editor.destroy();
			view = undefined;
		};
	}

	onMount(() => {
		linking = !plain && localStorage.getItem(LINKING_KEY) !== 'off';
		let stop: (() => void) | undefined;
		let gone = false;
		import('./live-editor.ts').then(
			(module) => {
				if (gone) return;
				cm = module;
				stop = start();
				if (wanted) view?.focus();
			},
			() => (notLoaded = true)
		);
		return () => {
			gone = true;
			stop?.();
		};
	});

	$effect(() => {
		const next = context;
		if (!mounted) return;
		untrack(() => {
			view!.dispatch({ effects: cm.setContext.of(next) });
			read(view!);
		});
	});

	// A text put in from outside (a draft taken back, the other version) is one undo step.
	$effect(() => {
		const next = value;
		if (!mounted) return;
		untrack(() => {
			if (next === view!.state.doc.toString()) return;
			view!.dispatch({
				changes: { from: 0, to: view!.state.doc.length, insert: next.replace(/\r\n?/g, '\n') },
				userEvent: 'input.replace'
			});
		});
	});
</script>

<svelte:window onkeydown={(event) => event.key === 'Tab' && (tabbing = true)} />
<svelte:document onpointerdown={() => (tabbing = false)} />

<!-- In the room a sheet has no frame: the caret is the focus, and whoever came by Tab sees the
     toolbar's line drawn under their hand. A boxed editor keeps the ring of a field. -->
<div
	data-keys={tabbing ? '' : undefined}
	class={[
		'md-editor relative',
		room
			? 'md-room [&[data-keys]:has(.cm-content:focus)_[data-editor-bar]]:border-focus'
			: 'rounded-lg bg-panel-2 p-2 has-[.cm-content:focus-visible]:outline-2 has-[.cm-content:focus-visible]:outline-offset-2 has-[.cm-content:focus-visible]:outline-focus'
	]}
>
	<!-- Over the text while it scrolls, and under the room's top bar. -->
	<div
		bind:this={toolbar}
		data-editor-bar
		class={[
			'sticky top-0 z-10 py-1',
			room ? 'border-b-2 border-transparent bg-panel' : 'bg-panel-2'
		]}
	>
		<div class="relative overflow-x-auto bg-inherit py-0.5">
			<FormattingToolbar
				onCommand={runCommand}
				{locale}
				imageInsertEnabled={!!imageInsert}
				hideable={room && !plain}
				wrap={!room}
				{pressed}
			>
				{#snippet link(item)}
					<Popover.Root bind:open={() => linkOpen, openLink}>
						<Tooltip.Root>
							<Tooltip.Trigger>
								{#snippet child({ props })}
									<Popover.Trigger {...props}>
										{#snippet child({ props: popover })}
											<button
												{...popover}
												{...item}
												class="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-expanded:bg-panel-2"
												aria-label={t.toolbar.link}
											>
												<LinkIcon aria-hidden="true" class="size-5" />
											</button>
										{/snippet}
									</Popover.Trigger>
								{/snippet}
							</Tooltip.Trigger>
							<Tooltip.Content>{t.toolbar.link}</Tooltip.Content>
						</Tooltip.Root>
						<Popover.Portal>
							<Popover.Content
								class="z-50 w-80 max-w-[calc(100vw-2rem)] rounded-lg bg-popover p-4 float-edge"
								sideOffset={6}
								aria-label={t.toolbar.link}
								onOpenAutoFocus={(event) => {
									event.preventDefault();
									linkInput?.focus();
								}}
								onCloseAutoFocus={(event) => {
									event.preventDefault();
									view?.focus();
								}}
							>
								<form class="grid gap-3" onsubmit={addLink}>
									<label class="grid gap-1 text-meta font-semibold text-muted">
										{t.editor.linkText}
										<input
											class="min-h-11 rounded-md bg-panel-2 px-3 text-body font-normal text-ink"
											bind:value={linkWords}
										/>
									</label>
									<label class="grid gap-1 text-meta font-semibold text-muted">
										{t.editor.linkTarget}
										<input
											class="min-h-11 rounded-md bg-panel-2 px-3 text-body font-normal text-ink"
											list="{uid}-entries"
											autocomplete="off"
											bind:this={linkInput}
											bind:value={linkTarget}
											onkeydown={(event) => {
												// A list of suggestions can keep Enter from submitting the form.
												if (event.key !== 'Enter' || event.isComposing) return;
												event.preventDefault();
												event.currentTarget.form?.requestSubmit();
											}}
										/>
									</label>
									{#if !plain}
										<datalist id="{uid}-entries">
											{#each targets as target (target.slug)}
												<option value={target.name}></option>
											{/each}
										</datalist>
									{/if}
									<Button type="submit" disabled={!linkTarget.trim()}>{t.editor.linkInsert}</Button>
								</form>
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
				{/snippet}
			</FormattingToolbar>
		</div>
	</div>

	<div bind:this={wrapper} class={['relative', room ? 'pt-3' : 'rounded-md bg-field px-4 py-3']}>
		{#if notLoaded}
			<p class="mb-2 text-meta font-medium text-danger" role="alert">{t.editor.notLoaded}</p>
		{/if}
		<div bind:this={host} class={[!room && 'min-h-64']}>
			{#if !mounted}
				<div class="font-serif whitespace-pre-wrap text-ink" aria-busy="true">{value}</div>
			{/if}
		</div>
		{#if pressedName && choice}
			<div
				class="absolute z-20 w-80 max-w-full rounded-lg bg-popover p-4 float-edge"
				style={pressedName.at}
				role="dialog"
				tabindex="-1"
				aria-label={pressedName.found.name}
				onkeydown={(event) => {
					if (event.key !== 'Escape') return;
					// The room's own Escape would leave it.
					event.preventDefault();
					closeName();
				}}
			>
				{#key `${pressedName.found.kind} ${pressedName.found.start}`}
					{@render choice(pressedName.found, closeName)}
				{/key}
			</div>
		{/if}
		{#if menuOpen && trigger}
			<div class="absolute z-20 w-80 max-w-full" style={menuAt}>
				<MentionMenu
					id="{uid}-menu"
					query={trigger.query}
					{matches}
					highlightedIndex={effective}
					onSelect={pick}
					{locale}
				/>
			</div>
		{/if}
	</div>

	<!-- In the writing room these are in its menu, and a name says what it is when pressed. -->
	{#if !plain && !room}
		<div class="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-muted">
			<label class="flex min-h-11 items-center gap-2">
				<input
					type="checkbox"
					class="size-4 accent-ink"
					checked={linking}
					onchange={(event) => setLinking(event.currentTarget.checked)}
				/>
				{t.editor.names.linkAsYouType}
			</label>
			{#if marked.unknown}
				<p><span class="name-unknown">{t.editor.names.sample}</span> {t.editor.names.unknown}</p>
			{/if}
			{#if ambiguous}
				<p>
					<span class="name-ambiguous">{t.editor.names.sample}</span>
					{t.editor.names.ambiguous}
				</p>
			{/if}
		</div>
	{/if}
	<p class="sr-only" role="status">{announced}</p>
	<p class="sr-only" role="status">
		{menuOpen && trigger ? all.entry.mentionMenu.matching(trigger.query) : ''}
	</p>

	{#if imageInsert}
		<ImagePicker
			bind:open={imageDialogOpen}
			data={{
				universeSlug: imageInsert.universeSlug,
				entitySlug: imageInsert.entitySlug,
				assets: imageInsert.assets,
				aiEnabled: imageInsert.aiEnabled,
				hasImageStyle: imageInsert.hasImageStyle,
				picture: imageInsert.picture
			}}
			onPick={insertImageAtSelection}
			{locale}
		/>
	{/if}
</div>

<style>
	/* The text as it reads (`live-editor.ts` draws it), at the reading view's own type, so that
	 * nothing changes size between reading and writing. */
	.md-editor :global(.cm-editor) {
		color: var(--color-ink);
	}
	.md-editor :global(.cm-editor.cm-focused) {
		outline: none;
	}
	.md-editor :global(.cm-scroller) {
		overflow: visible;
		font-family: var(--font-serif);
		font-size: var(--text-entry);
		line-height: var(--text-entry--line-height);
	}
	.md-editor :global(.cm-content) {
		padding: 0 0 2rem;
		caret-color: var(--color-ink);
	}
	.md-room :global(.cm-content) {
		min-height: 45dvh;
	}
	.md-editor :global(.cm-line) {
		padding: 0;
	}
	/* The native caret and selection are hidden by `drawSelection`. */
	.md-editor :global(.cm-cursor) {
		border-left: 2px solid var(--color-ink);
	}
	.md-editor :global(.cm-selectionBackground),
	.md-editor :global(.cm-editor.cm-focused .cm-selectionBackground) {
		background: color-mix(in oklab, var(--color-ink) 16%, transparent);
	}
	.md-editor :global(.cm-placeholder) {
		color: var(--color-muted);
	}

	/* Lines. */
	/* A blank line is the space between paragraphs, not a whole line of it. */
	.md-editor :global(.cm-blank) {
		line-height: 1.1;
	}
	.md-editor :global(.cm-heading) {
		font-family: var(--font-display);
		font-weight: 640;
		letter-spacing: -0.02em;
		line-height: 1.25;
		padding-block: 0.5em 0.1em;
	}
	.md-editor :global(.cm-h1),
	.md-editor :global(.cm-h2) {
		font-size: 1.45em;
	}
	.md-editor :global(.cm-h3) {
		font-size: 1.2em;
	}
	.md-editor :global(.cm-quote) {
		color: var(--color-muted);
		font-style: italic;
		padding-left: 1.1rem;
	}
	.md-editor :global(.cm-item) {
		padding-left: 1.4em;
		text-indent: -1.4em;
	}
	.md-editor :global(.cm-item > *) {
		text-indent: 0;
	}
	.md-editor :global(.cm-bullet) {
		display: inline-block;
		width: 1.4em;
		color: var(--color-muted);
	}

	/* Words. */
	.md-editor :global(.cm-strong) {
		font-weight: 700;
	}
	.md-editor :global(.cm-em) {
		font-style: italic;
	}
	.md-editor :global(.cm-code) {
		font-family: var(--font-mono);
		font-size: 0.85em;
	}
	.md-editor :global(.cm-link) {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.md-editor :global(.cm-syntax) {
		color: var(--color-muted);
	}
	.md-editor :global(.cm-mention) {
		background: var(--color-panel-2);
		border-radius: 0.5rem;
		padding: 0.05em 0.2em;
		font-weight: 600;
		box-decoration-break: clone;
		-webkit-box-decoration-break: clone;
	}
	.md-editor :global([data-cell][data-placeholder]:empty::before) {
		content: attr(data-placeholder);
		color: var(--color-muted);
	}
	/* Punctuation follows a name with no gap. */
	.md-editor :global(.cm-mention.cm-tight) {
		padding-inline-end: 0;
	}
	.md-editor :global(.cm-mention.cm-short) {
		white-space: nowrap;
	}
	.md-editor :global(.cm-mention .mention-token) {
		vertical-align: -0.06em;
	}

	/* A hidden passage: one tinted block, its label on top. */
	.md-editor :global(.cm-hidden),
	.md-editor :global(.cm-hidden-label),
	.md-editor :global(.cm-hidden-end),
	.md-editor :global(.cm-hidden-widget) {
		background: var(--color-panel-2);
		padding-inline: 1.125rem;
	}
	.md-editor :global(.cm-hidden .cm-mention),
	.md-editor :global(.cm-hidden-widget .cm-mention) {
		background: var(--color-panel);
	}
	.md-editor :global(.cm-hidden-label) {
		border-radius: 1rem 1rem 0 0;
		padding-top: 0.75rem;
		font-family: var(--font-sans);
		font-size: var(--text-meta);
		font-weight: 600;
		line-height: 1.4;
		color: var(--color-muted);
		cursor: default;
		user-select: none;
	}
	/* The block's foot, and a breath under it: a widget takes padding, never margin. */
	.md-editor :global(.cm-hidden-end) {
		background: none;
		padding: 0 0 0.75rem;
	}
	.md-editor :global(.cm-hidden-end)::before {
		content: '';
		display: block;
		height: 0.75rem;
		border-radius: 0 0 1rem 1rem;
		background: var(--color-panel-2);
	}

	/* Tables and images, with their own small tools. */
	.md-editor :global(.cm-table),
	.md-editor :global(.cm-image) {
		padding-block: 0.25rem;
		cursor: default;
	}
	.md-editor :global(.cm-table-scroll) {
		position: relative;
		overflow-x: auto;
		padding: 2px;
	}
	.md-editor :global(.cm-table table) {
		width: 100%;
		border-collapse: separate;
		border-spacing: 2px;
		font-family: var(--font-sans);
		font-size: var(--text-body);
		line-height: 1.5;
	}
	.md-editor :global(.cm-table th),
	.md-editor :global(.cm-table td) {
		background: var(--color-panel-2);
		border-radius: 0.5rem;
		padding: 0;
		text-align: left;
		vertical-align: top;
	}
	.md-editor :global(.cm-hidden-widget th),
	.md-editor :global(.cm-hidden-widget td) {
		background: var(--color-panel);
	}
	.md-editor :global(.cm-table th) {
		font-weight: 700;
	}
	.md-editor :global(.cm-table [data-cell]) {
		min-width: 6rem;
		min-height: 2.75rem;
		border-radius: 0.5rem;
		padding: 0.625rem 0.75rem;
		outline: none;
	}
	.md-editor :global(.cm-table [data-cell]:focus) {
		box-shadow: inset 0 0 0 2px var(--color-ink);
	}
	.md-editor :global(.cm-image img) {
		border-radius: 1rem;
	}
	/* A table's tools show while the caret is in it, an image's over the picture. */
	.md-editor :global(.cm-block-tools) {
		flex-wrap: wrap;
		gap: 0.25rem;
		padding-top: 0.25rem;
		font-family: var(--font-sans);
		font-size: var(--text-meta);
		line-height: 1.4;
	}
	.md-editor :global(.cm-table .cm-block-tools) {
		display: none;
	}
	.md-editor :global(.cm-table:focus-within .cm-block-tools),
	.md-editor :global(.cm-image .cm-block-tools) {
		display: flex;
	}
	.md-editor :global(.cm-block-tools button) {
		min-height: 2.75rem;
		cursor: pointer;
		border-radius: 0.75rem;
		padding-inline: 0.75rem;
		font-weight: 600;
		color: var(--color-ink-2);
	}
	.md-editor :global(.cm-block-tools button:hover),
	.md-editor :global(.cm-block-tools button[aria-pressed='true']) {
		background: var(--color-panel-2);
	}
	.md-editor :global(.cm-block-tools button:focus-visible) {
		outline: 2px solid var(--color-ring);
	}
</style>
