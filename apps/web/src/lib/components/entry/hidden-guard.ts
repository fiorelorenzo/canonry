/**
 * Guardrail 6 in the editor (LOR-2264): the filter every change of the text goes through, so that
 * hidden text stays hidden whatever is done to it. Only hiding and showing write or take a fence.
 */
import {
	EditorState,
	StateEffect,
	StateField,
	Transaction,
	type TransactionSpec
} from '@codemirror/state';
import {
	guardHidden,
	imageEdit,
	sealFences,
	touchesHidden,
	type Change,
	type Edit
} from './editor-doc.ts';

const HEADING = /^(#{1,6})[ \t]+/;
const QUOTE = /^>[ \t]?/;
const BULLET = /^([ \t]*)[-*+][ \t]+/;

/** The marker a line starts with, which is not typed into and is taken with one Backspace. */
export function lineMarker(line: string): number {
	return (HEADING.exec(line) ?? QUOTE.exec(line) ?? BULLET.exec(line))?.[0].length ?? 0;
}

/** The mentions of one line, as offsets in the text. */
export function mentionsOn(state: EditorState, at: number): { from: number; to: number }[] {
	const line = state.doc.lineAt(at);
	return [...line.text.matchAll(/\[\[[^\]\n]+\]\]/g)].map((match) => ({
		from: line.from + match.index,
		to: line.from + match.index + match[0].length
	}));
}

/** Typing at the edge of a name goes beside it, not into it, and typing before a line's marker
 * goes after it: both are marks nobody sees. */
function beside(state: EditorState, change: Change): Change | null {
	if (change.from !== change.to || change.insert === '' || change.insert.includes('\n'))
		return null;
	const at = change.from;
	const line = state.doc.lineAt(at);
	const marker = lineMarker(line.text);
	if (marker && at >= line.from && at < line.from + marker) {
		return { from: line.from + marker, to: line.from + marker, insert: change.insert };
	}
	for (const { from, to } of mentionsOn(state, at)) {
		const edge = at === from + 2 || at === from + 1 ? from : null;
		const other = at === to - 2 || at === to - 1 ? to : null;
		const moved = edge ?? other;
		if (moved !== null) return { from: moved, to: moved, insert: change.insert };
	}
	return null;
}

export const hiddenGuard = EditorState.transactionFilter.of((transaction) => {
	if (
		!transaction.docChanged ||
		// Hiding and showing are the two edits that write and take fences.
		transaction.isUserEvent('input.hide') ||
		transaction.isUserEvent('undo') ||
		transaction.isUserEvent('redo') ||
		// A new text put in from outside is taken as it is.
		transaction.isUserEvent('input.replace')
	) {
		return transaction;
	}
	const state = transaction.startState;
	const changes: Change[] = [];
	transaction.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
		changes.push({ from, to, insert: inserted.toString() });
	});
	const typed = transaction.isUserEvent('input.type');
	const pasted =
		transaction.isUserEvent('input.paste') ||
		transaction.isUserEvent('input.drop') ||
		transaction.isUserEvent('move.drop');
	let moved = false;
	const placed = changes.map((change) => {
		// Only a lone change is moved: beside another, it could land in what that one takes.
		const aside = (typed || pasted) && changes.length === 1 ? beside(state, change) : null;
		if (aside) moved = true;
		return aside ?? change;
	});
	const doc = state.doc.toString();
	const guarded = guardHidden(doc, placed);
	// A phone keyboard can send what it composed as plain `input`.
	const keyboard = typed || transaction.annotation(Transaction.userEvent) === 'input';
	const event = keyboard ? 'type' : pasted ? 'paste' : 'other';
	const sealed = sealFences(doc, guarded ?? placed, event);
	if (!moved && !guarded && !sealed) return transaction;

	const result = sealed?.changes ?? guarded ?? placed;
	const kept =
		!moved &&
		!guarded &&
		result.length === changes.length &&
		result.every((change, i) => change.insert === changes[i]!.insert);
	/** The end of the last text put in, or where the first change was. */
	let caret = result[0]?.from ?? 0;
	let shift = 0;
	for (const { from, to, insert } of result) {
		// A line break added to keep a fence on its line is not where the caret goes.
		if (insert) caret = from + shift + insert.length - (insert.endsWith('\n') ? 1 : 0);
		shift += insert.length - (to - from);
	}
	const userEvent = transaction.annotation(Transaction.userEvent);
	return [
		{
			changes: result,
			selection: kept ? transaction.selection : { anchor: Math.max(0, caret) },
			scrollIntoView: true,
			userEvent
		},
		{
			changes: sealed?.fixes ?? [],
			selection: sealed?.anchor === undefined ? undefined : { anchor: sealed.anchor },
			sequential: true
		}
	];
});

/** What the editor dispatches for an edit of the toolbar or a key. */
export function editSpec(edit: Edit, userEvent: string): TransactionSpec {
	return {
		changes: edit.changes,
		selection: { anchor: edit.anchor, head: edit.head },
		scrollIntoView: true,
		userEvent
	};
}

// ------------------------------------------------------------------ pictures on their way

/** Where a pasted or dropped picture goes once it is uploaded, and whether that was hidden. */
export interface Place {
	from: number;
	to: number;
	hidden: boolean;
}

export const holdPlace = StateEffect.define<{ id: number; from: number; to: number }>();

/** A position after `transaction`. Hiding rewrites the lines it hides, and a place in them keeps
 * its distance from their start, past the fence. */
function moved(at: number, transaction: Transaction): number {
	let inside: number | null = null;
	if (transaction.isUserEvent('input.hide')) {
		transaction.changes.iterChanges((from, to, start, end, inserted) => {
			const fence = inserted.line(1).length + 1;
			if (inserted.lines > 1 && at >= from && at <= to) {
				inside = Math.min(start + fence + at - from, end - ':::'.length - 1);
			}
		});
	}
	return inside ?? transaction.changes.mapPos(at, -1);
}

export const heldPlaces = StateField.define<ReadonlyMap<number, Place>>({
	create: () => new Map(),
	update(places, transaction) {
		let next = places;
		if (transaction.docChanged && places.size > 0) {
			next = new Map(
				[...places].map(([id, { from, to, hidden }]) => {
					const start = moved(from, transaction);
					return [id, { from: start, to: Math.max(start, moved(to, transaction)), hidden }];
				})
			);
		}
		for (const effect of transaction.effects) {
			if (!effect.is(holdPlace)) continue;
			const { id, from, to } = effect.value;
			const hidden =
				next.get(id)?.hidden === true || touchesHidden(transaction.state.doc.toString(), from, to);
			next = new Map(next).set(id, { from, to, hidden });
		}
		return next;
	}
});

/** The edit that puts an uploaded picture where it was pasted, whether the players must not have
 * it (it was pasted into a hidden passage, or its place is in one now), and where it ends. */
export function pictureSpec(
	state: EditorState,
	id: number,
	url: string
): { spec: TransactionSpec; hidden: boolean; after: number } {
	const { main } = state.selection;
	const place = state.field(heldPlaces).get(id) ?? { from: main.from, to: main.to, hidden: false };
	const doc = state.doc.toString();
	const edit = imageEdit(doc, place.from, place.to, url, 100);
	// The caret goes on from the picture only if it has not left the place since.
	const there = main.from === place.from && main.to === place.to;
	return {
		spec: {
			changes: edit.changes,
			selection: there ? { anchor: edit.anchor } : undefined,
			userEvent: 'input.image'
		},
		hidden: place.hidden || touchesHidden(doc, place.from, place.to),
		after: edit.anchor
	};
}
