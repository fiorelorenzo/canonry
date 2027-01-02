/**
 * The writing editor (LOR-2264): CodeMirror over the entry's own Markdown, drawn as it will read.
 * Names are chips, a hidden passage is a tinted block, tables are tables, and the marks that say so
 * are out of sight. The document is the stored text, character for character: nothing is converted
 * on the way in or out, and undo is the editor's own.
 */
import {
	EditorState,
	StateEffect,
	StateField,
	type Extension,
	type Range
} from '@codemirror/state';
import {
	Decoration,
	drawSelection,
	dropCursor,
	EditorView,
	keymap,
	placeholder,
	type DecorationSet,
	type KeyBinding
} from '@codemirror/view';
import {
	copyLineDown,
	copyLineUp,
	defaultKeymap,
	history,
	historyKeymap,
	moveLineDown,
	moveLineUp,
	transposeChars
} from '@codemirror/commands';
import { matchImageToken, type KindedTarget } from '#lib/markdown.ts';
import { FLAG_TINT_CLASS } from '#lib/components/audit/flag-marks.ts';
import { mentionKey } from '@canonry/lang';
import {
	clipboardText,
	continueBlock,
	hiddenBlocks,
	parseTable,
	tableRanges,
	toggleInline,
	type Edit
} from './editor-doc.ts';
import {
	BulletWidget,
	HiddenEndWidget,
	HiddenLabelWidget,
	ImageWidget,
	TableWidget,
	TokenWidget,
	type EditorWords
} from './editor-widgets.ts';
import { editSpec, heldPlaces, hiddenGuard, lineMarker, mentionsOn } from './hidden-guard.ts';

// What the component needs of CodeMirror comes from here, so that all of it is loaded with this
// module, when the room first opens.
export { EditorState, EditorView };
export { heldPlaces, holdPlace, pictureSpec } from './hidden-guard.ts';
export { isolateHistory, redo, undo } from '@codemirror/commands';
import { nameMarks, pressableNames, type NameIndex } from './live-links.ts';
import { pastedMarkdown } from './paste.ts';

export interface EditorContext {
	/** Text that is not canon, a rules page: no names marked, linked or drawn as mentions. */
	plain: boolean;
	/** `null` until the world's names have arrived. */
	names: NameIndex | null;
	/** Every name and alias, as mentions compare them. */
	mentions: ReadonlyMap<string, KindedTarget>;
	/** Slugs of the entries that are over by the session this text is of. */
	ended: ReadonlySet<string>;
	/** Names the GM has said are no entries, lower case. */
	refused: ReadonlySet<string>;
	/** The sentences something does not add up in (LOR-1276). */
	tint?: (text: string) => readonly { start: number; end: number }[];
	words: EditorWords;
}

export const setContext = StateEffect.define<EditorContext>();

const contextField = StateField.define<EditorContext | null>({
	create: () => null,
	update(value, transaction) {
		for (const effect of transaction.effects) if (effect.is(setContext)) value = effect.value;
		return value;
	}
});

// ------------------------------------------------------------------ decorations

/** A short name stays on one line with its token; a long one breaks, as where it is read. */
const chip = (name: string) => (name.length > 24 ? 'cm-mention' : 'cm-mention cm-short');

const INLINE =
	/(!\[[^\]\n]*\]\([^)\n]*\))|\[\[([^\]\n]+)\]\]|\[([^\]\n]*)\]\(([^)\n]*)\)|\*\*(?=\S)((?:[^*\n]|\*(?!\*))+?)\*\*|\*(?=[^\s*])([^*\n]+?)\*|(?<![\p{L}\p{N}_])_(?=\S)([^_\n]+?)_(?![\p{L}\p{N}_])|`([^`\n]+)`/gu;

const HEADING = /^(#{1,6})[ \t]+/;
const QUOTE = /^>[ \t]?/;
const BULLET = /^([ \t]*)[-*+][ \t]+/;
const NUMBER = /^[ \t]*\d+[.)][ \t]+/;

/** The names of `doc` that open something when pressed. */
export function pressedIn(
	doc: string,
	context: EditorContext,
	marks = context.names ? nameMarks(doc, context.names) : []
) {
	if (context.plain || !context.names) return [];
	return pressableNames(doc, context.names, marks, {
		ended: context.ended,
		refused: context.refused,
		resolve: (name) => context.mentions.get(mentionKey(name))?.slug
	});
}

interface Drawing {
	all: DecorationSet;
	atomic: DecorationSet;
}

function draw(state: EditorState): Drawing {
	const context = state.field(contextField);
	const all: Range<Decoration>[] = [];
	const atomic: Range<Decoration>[] = [];
	if (!context) return { all: Decoration.none, atomic: Decoration.none };
	const { words } = context;
	const doc = state.doc.toString();
	const selected = state.selection.ranges;
	/** A caret inside, or a selection reaching in: a caret at an edge leaves the marks hidden. */
	const touched = (from: number, to: number) =>
		selected.some((range) => range.from < to && range.to > from);
	const hide = (from: number, to: number, spec: Parameters<typeof Decoration.replace>[0] = {}) => {
		const range = Decoration.replace(spec).range(from, to);
		all.push(range);
		atomic.push(range);
	};
	const mark = (from: number, to: number, className: string) => {
		if (to > from) all.push(Decoration.mark({ class: className }).range(from, to));
	};
	/** The kind's token, inside the chip of the name that starts at `at`. */
	const token = (at: number, kind: KindedTarget['kind']) =>
		all.push(Decoration.widget({ widget: new TokenWidget(kind), side: 1 }).range(at));

	const blocks = hiddenBlocks(doc);
	/** Lines drawn whole by something else: fences, tables and images on a line of their own. */
	const taken: { from: number; to: number }[] = [];
	const inside = (from: number) =>
		blocks.find(
			(block) => from > block.open.to && from < (block.close ? block.close.from : doc.length + 1)
		);

	for (const block of blocks) {
		const label = block.kind === 'secret' ? words.hidden : words.gmNote;
		hide(block.open.from, block.open.to, { widget: new HiddenLabelWidget(label), block: true });
		taken.push(block.open);
		if (block.close) {
			const end = block.kind === 'secret' ? words.hiddenEnd : words.gmNoteEnd;
			hide(block.close.from, block.close.to, { widget: new HiddenEndWidget(end), block: true });
			taken.push(block.close);
		}
	}
	for (const table of tableRanges(doc)) {
		const source = doc.slice(table.from, table.to);
		// A delimiter row alone is still being typed.
		if (parseTable(source).rows.length === 0) continue;
		const widget = new TableWidget(source, words, inside(table.from) !== undefined);
		hide(table.from, table.to, { widget, block: true });
		taken.push(table);
	}
	taken.sort((a, b) => a.from - b.from);

	function inline(text: string, offset: number): void {
		for (const match of text.matchAll(INLINE)) {
			const [whole, image, name, label, , strong, star, under, code] = match;
			const from = offset + match.index;
			const to = from + whole.length;
			if (image !== undefined) {
				if (matchImageToken(image, 0)?.end === image.length) {
					hide(from, to, { widget: new ImageWidget(image, words, false) });
				}
			} else if (name !== undefined) {
				if (context!.plain) continue;
				const target = context!.mentions.get(mentionKey(name));
				const tight = /^[.,;:!?)]/.test(text.slice(from - offset + whole.length));
				mark(from, to, target ? `${chip(name)}${tight ? ' cm-tight' : ''}` : 'mention-unresolved');
				hide(from, from + 2);
				hide(to - 2, to);
				if (target?.kind) token(from + 2, target.kind);
			} else if (label !== undefined) {
				const end = from + 1 + label.length;
				mark(from + 1, end, 'cm-link');
				if (touched(from, to)) {
					mark(from, from + 1, 'cm-syntax');
					mark(end, to, 'cm-syntax');
				} else {
					hide(from, from + 1);
					hide(end, to);
				}
				inline(label, from + 1);
			} else {
				const body = strong ?? star ?? under ?? code ?? '';
				const size = (whole.length - body.length) / 2;
				mark(from + size, to - size, strong ? 'cm-strong' : code ? 'cm-code' : 'cm-em');
				if (touched(from, to)) {
					mark(from, from + size, 'cm-syntax');
					mark(to - size, to, 'cm-syntax');
				} else {
					hide(from, from + size);
					hide(to - size, to);
				}
				if (!code) inline(body, from + size);
			}
		}
	}

	let next = 0;
	for (let i = 1; i <= state.doc.lines; i += 1) {
		const { from, to, text } = state.doc.line(i);
		while (next < taken.length && taken[next]!.to < from) next += 1;
		if (next < taken.length && taken[next]!.from <= from) continue;
		const block = inside(from);
		const classes: string[] = [];
		if (block) {
			classes.push('cm-hidden');
			if (from === block.open.to + 1) classes.push('cm-hidden-first');
			if (block.close ? to + 1 === block.close.from : to === doc.length) {
				classes.push('cm-hidden-last');
			}
		}
		const image = text.startsWith('![') ? matchImageToken(text, 0) : null;
		if (image && image.end === text.length) {
			const widget = new ImageWidget(text, words, block !== undefined);
			hide(from, to, { widget, block: true });
			continue;
		}
		let content = 0;
		const heading = HEADING.exec(text);
		const quote = !heading && QUOTE.exec(text);
		const bullet = !heading && !quote && BULLET.exec(text);
		if (heading) {
			classes.push(`cm-heading cm-h${heading[1]!.length}`);
			content = heading[0].length;
			hide(from, from + content);
		} else if (quote) {
			classes.push('cm-quote');
			content = quote[0].length;
			hide(from, from + content);
		} else if (bullet) {
			classes.push('cm-item');
			content = bullet[0].length;
			hide(from + bullet[1]!.length, from + content, { widget: new BulletWidget() });
		} else if (NUMBER.test(text)) classes.push('cm-item');
		// The mark that keeps a typed fence from being one is not read, so it is not drawn.
		const escape = /^([ \t]*)\\(?=:::)/.exec(text);
		if (escape) {
			const at = from + escape[1]!.length;
			if (touched(at, at + 1)) mark(at, at + 1, 'cm-syntax');
			else hide(at, at + 1);
		}
		if (text === '') classes.push('cm-blank');
		if (classes.length > 0) {
			all.push(Decoration.line({ class: classes.join(' ') }).range(from));
		}
		inline(text.slice(content), from + content);
	}

	if (!context.plain && context.names) {
		const marks = nameMarks(doc, context.names);
		for (const name of marks) {
			if (name.kind !== 'unknown') mark(name.start, name.end, `name-${name.kind}`);
		}
		for (const name of pressedIn(doc, context, marks)) {
			mark(name.start, name.end, `name-${name.kind}`);
		}
	}
	for (const { start, end } of context.tint?.(doc) ?? []) mark(start, end, FLAG_TINT_CLASS);

	return { all: Decoration.set(all, true), atomic: Decoration.set(atomic, true) };
}

const drawing = StateField.define<Drawing>({
	create: draw,
	update(value, transaction) {
		const changed =
			transaction.docChanged ||
			transaction.selection !== undefined ||
			transaction.effects.some((effect) => effect.is(setContext));
		return changed ? draw(transaction.state) : value;
	},
	provide: (field) => [
		EditorView.decorations.from(field, (value) => value.all),
		EditorView.atomicRanges.of((view) => view.state.field(field).atomic)
	]
});

// ------------------------------------------------------------------ keys

export function applyEdit(view: EditorView, edit: Edit, userEvent: string): void {
	view.dispatch(editSpec(edit, userEvent));
}

/** Backspace and Delete against a hidden mark take the mark: a name loses its link and keeps its
 * words, a heading or a list item becomes a plain line. */
function unmark(view: EditorView, forward: boolean): boolean {
	const { state } = view;
	const range = state.selection.main;
	if (!range.empty) return false;
	const at = range.head;
	const line = state.doc.lineAt(at);
	const marker = lineMarker(line.text);
	if (!forward && marker && at === line.from + marker) {
		view.dispatch({ changes: { from: line.from, to: at }, userEvent: 'delete.backward' });
		return true;
	}
	const mention = mentionsOn(state, at).find(({ from, to }) =>
		forward ? at === from || at === from + 2 : at === to || at === to - 2
	);
	if (!mention) return false;
	view.dispatch({
		changes: [
			{ from: mention.from, to: mention.from + 2 },
			{ from: mention.to - 2, to: mention.to }
		],
		userEvent: 'delete.unlink'
	});
	return true;
}

function enter(view: EditorView): boolean {
	const range = view.state.selection.main;
	if (!range.empty) return false;
	const edit = continueBlock(view.state.doc.toString(), range.head);
	if (!edit) return false;
	applyEdit(view, edit, 'input');
	return true;
}

export function inline(view: EditorView, marker: '**' | '*'): boolean {
	const { from, to } = view.state.selection.main;
	applyEdit(view, toggleInline(view.state.doc.toString(), from, to, marker), 'input.format');
	return true;
}

// Each would carry a line or a letter across a fence without a trace that it had been hidden.
const ACROSS_FENCES: readonly unknown[] = [
	copyLineDown,
	copyLineUp,
	moveLineDown,
	moveLineUp,
	transposeChars
];
const plainKeys = defaultKeymap.filter(
	(binding) => ![binding.run, binding.shift].some((run) => run && ACROSS_FENCES.includes(run))
);

const writingKeys: KeyBinding[] = [
	{ key: 'Backspace', run: (view) => unmark(view, false) },
	{ key: 'Delete', run: (view) => unmark(view, true) },
	{ key: 'Enter', run: enter },
	{ key: 'Mod-b', run: (view) => inline(view, '**') },
	{ key: 'Mod-i', run: (view) => inline(view, '*') }
];

// ------------------------------------------------------------------ paste

const picturesIn = (data: DataTransfer) =>
	[...data.files].filter((file) => file.type.startsWith('image/'));
const parseHtml = (html: string) => new DOMParser().parseFromString(html, 'text/html').body;

/** Paste and drop. Pictures go to `onPictures`, with the number of those that came only as a
 * mention in the pasted page and cannot be had. */
const pasting = (onPictures: (files: File[], left: number) => void) =>
	EditorView.domEventHandlers({
		drop(event, view) {
			const files = event.dataTransfer ? picturesIn(event.dataTransfer) : [];
			if (files.length === 0) return false;
			event.preventDefault();
			const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
			if (at !== null) view.dispatch({ selection: { anchor: at } });
			onPictures(files, 0);
			return true;
		},
		paste(event, view) {
			const clipboard = event.clipboardData;
			if (!clipboard) return false;
			const html = clipboard.getData('text/html');
			const page = html ? parseHtml(html) : null;
			const files = picturesIn(clipboard);
			// A picture with no words round it is the thing pasted; a word processor also sends a
			// picture of the words, which is not.
			if (files.length > 0 && !page?.textContent?.trim()) {
				event.preventDefault();
				onPictures(files, 0);
				return true;
			}
			const left = page?.querySelectorAll('img').length ?? 0;
			if (left > 0) onPictures([], left);
			const markdown = pastedMarkdown(html, clipboard.getData('text/plain'), parseHtml);
			if (markdown === null) return false;
			event.preventDefault();
			const { doc } = view.state;
			const line = doc.lineAt(view.state.selection.main.from);
			// Blocks start with a blank line over them, or they join the paragraph above.
			let lead = '';
			if (markdown.includes('\n')) {
				if (view.state.selection.main.from > line.from) lead = '\n\n';
				else if (line.number > 1 && doc.line(line.number - 1).text !== '') lead = '\n';
			}
			view.dispatch({
				...view.state.replaceSelection(lead + markdown),
				scrollIntoView: true,
				userEvent: 'input.paste'
			});
			return true;
		}
	});

/** CodeMirror says what is carried, not from where: the selection, its line, or a table. */
function carried(text: string, state: EditorState): string {
	const doc = state.doc.toString();
	const { from, to } = state.selection.main;
	if (from < to && state.sliceDoc(from, to) === text) return clipboardText(doc, from, to);
	const line = state.doc.lineAt(from);
	if (from === to && line.text === text) return clipboardText(doc, line.from, line.to);
	const block = hiddenBlocks(doc).find(({ open, close }) => {
		const content = doc.slice(open.to + 1, close ? close.from - 1 : doc.length);
		return content.includes(text);
	});
	return block ? `:::${block.kind}\n${text}\n:::` : text;
}

// ------------------------------------------------------------------ the editor

export function editorExtensions(options: {
	context: EditorContext;
	label: string;
	placeholder: string;
	/** Keys the component takes first: the mention menu's. */
	keys: readonly KeyBinding[];
	scrollTop: () => number;
	onPictures: (files: File[], left: number) => void;
}): Extension[] {
	return [
		contextField.init(() => options.context),
		drawing,
		hiddenGuard,
		history(),
		heldPlaces,
		keymap.of([...options.keys]),
		keymap.of([...writingKeys, ...historyKeymap, ...plainKeys]),
		pasting(options.onPictures),
		// What is copied or dragged out of a hidden block stays hidden where it lands.
		EditorView.clipboardOutputFilter.of(carried),
		drawSelection(),
		dropCursor(),
		EditorView.lineWrapping,
		placeholder(options.placeholder),
		EditorView.contentAttributes.of({
			'aria-label': options.label,
			spellcheck: 'false',
			autocapitalize: 'sentences'
		}),
		// The caret stays clear of the bars that stick over the text.
		EditorView.scrollMargins.of(() => ({ top: options.scrollTop(), bottom: 32 }))
	];
}
