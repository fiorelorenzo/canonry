import { describe, expect, it } from 'vitest';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { history, undo } from '@codemirror/commands';
import { stripSecretsForPlayers } from '@canonry/lang';
import {
	clipboardText,
	continueBlock,
	hiddenBlocks,
	imageEdit,
	linkEdit,
	linkRange,
	picturesHidden,
	tableEdit,
	toggleHidden,
	toggleBlock,
	toggleInline,
	type Edit
} from './editor-doc.ts';
import { editSpec, heldPlaces, hiddenGuard, holdPlace, pictureSpec } from './hidden-guard.ts';

/** A repeatable stream of numbers, so a failure can be run again. */
function dice(seed: number) {
	let state = seed;
	return (sides: number) => {
		state = (state * 48271) % 2147483647;
		return state % sides;
	};
}

/** A text with hidden blocks in which every word is a character found nowhere else, so what
 * becomes of each one can be followed. */
function sample(roll: (sides: number) => number): string {
	let next = 0x4e00;
	const word = () => String.fromCharCode(next++, next++);
	const line = () => {
		const words = `${word()} ${word()}`;
		return ['', '## ', '- ', '1. ', '> ', ''][roll(6)] + (roll(5) === 0 ? `**${words}**` : words);
	};
	const lines = () => Array.from({ length: 1 + roll(3) }, () => (roll(6) === 0 ? '' : line()));
	const parts: string[] = [];
	for (let i = 2 + roll(3); i > 0; i -= 1) {
		const kind = roll(3);
		if (kind === 0) parts.push(...lines());
		else parts.push(kind === 1 ? ':::secret' : ':::gmnote', ...lines(), ':::');
	}
	// Some texts end in a block never closed, which hides all that follows.
	if (roll(8) === 0) parts.push(':::secret', ...lines());
	return parts.join('\n');
}

const MARKED = /[\u4e00-\u9fff]/g;

/** The marked characters of `doc` that the players do not read. */
function hidden(doc: string): Set<string> {
	const read = new Set(stripSecretsForPlayers(doc).match(MARKED) ?? []);
	return new Set((doc.match(MARKED) ?? []).filter((character) => !read.has(character)));
}

/** Every character that is still there is read, or not read, as before. One moved with `carried`
 * into a block is hidden with it, and no longer read: never the other way round. */
function expectKept(before: string, after: string, context: string, carried = ''): void {
	const was = hidden(before);
	const is = hidden(after);
	for (const character of after.match(MARKED) ?? []) {
		if (!before.includes(character)) continue;
		if (carried.includes(character) && is.has(character)) continue;
		expect(is.has(character), `${context}\n${JSON.stringify(after)}`).toBe(was.has(character));
	}
}

const open = (doc: string) => EditorState.create({ doc, extensions: [hiddenGuard, history()] });
const apply = (state: EditorState, spec: TransactionSpec) => state.update(spec).state;
function undone(state: EditorState): EditorState {
	let next = state;
	undo({ state, dispatch: (transaction) => (next = transaction.state) });
	return next;
}

const COMMANDS: Record<string, (doc: string, from: number, to: number) => Edit | null> = {
	bold: (doc, from, to) => toggleInline(doc, from, to, '**'),
	italic: (doc, from, to) => toggleInline(doc, from, to, '*'),
	heading: (doc, from, to) => toggleBlock(doc, from, to, 'heading'),
	list: (doc, from, to) => toggleBlock(doc, from, to, 'list'),
	link: (doc, from, to) => {
		const range = linkRange(doc, from, to);
		const words = doc.slice(range.from, range.to);
		return linkEdit(doc, from, to, words, 'https://example.org', new Map());
	},
	table: (doc, _from, to) => tableEdit(doc, to, ['A', 'B']),
	image: (doc, from, to) => imageEdit(doc, from, to, '/media/1', 100),
	enter: (doc, from) => continueBlock(doc, from)
};

describe('the toolbar and the keys over hidden text', () => {
	for (const [name, command] of Object.entries(COMMANDS)) {
		it(`${name} changes what the players read nowhere, and writes or takes no block`, () => {
			const roll = dice(7 + name.length);
			for (let round = 0; round < 300; round += 1) {
				const doc = sample(roll);
				const a = roll(doc.length + 1);
				const b = roll(3) === 0 ? a : roll(doc.length + 1);
				const [from, to] = a < b ? [a, b] : [b, a];
				const edit = command(doc, from, to);
				if (!edit) continue;
				const state = apply(open(doc), editSpec(edit, 'input.format'));
				const after = state.doc.toString();
				const context = `${name} ${from}-${to} of ${JSON.stringify(doc)}`;
				expectKept(doc, after, context);
				expect(hiddenBlocks(after).length, `${context}\n${JSON.stringify(after)}`).toBe(
					hiddenBlocks(doc).length
				);
				expect(undone(state).doc.toString()).toBe(doc);
			}
		});
	}
});

/** Text with fences that do not pair up, as a paste from elsewhere can bring. */
const JUNK = [
	':::',
	':::\n',
	'\n:::',
	'\n:::\n',
	':::secret',
	':::gmnote\nx',
	'x\n:::\ny',
	':::secret\nx\n:::',
	'::',
	':',
	'y'
];

/** As the editor dispatches typing and pasting: the caret goes after what came in. */
const replaced = (state: EditorState, from: number, to: number, insert: string, event: string) =>
	apply(state, {
		changes: { from, to, insert },
		selection: { anchor: from + insert.length },
		userEvent: event
	});

/** Whether text put down at `at` lands in a block, a fence line passing it inside or out. */
const intoABlock = (doc: string, at: number) =>
	hiddenBlocks(doc).some(
		({ open, close }) => at > open.from && at <= (close ? close.from : doc.length)
	);

describe('paste, cut, drag and undo over hidden text', () => {
	const range = (roll: (sides: number) => number, doc: string) => {
		const a = roll(doc.length + 1);
		const b = roll(doc.length + 1);
		return a < b ? [a, b] : [b, a];
	};

	it('opens nothing and closes nothing with a pasted fence that has no pair', () => {
		const roll = dice(11);
		for (let round = 0; round < 600; round += 1) {
			const doc = sample(roll);
			const [from, to] = range(roll, doc) as [number, number];
			const junk = JUNK[roll(JUNK.length)]!;
			const state = replaced(open(doc), from, roll(2) ? to : from, junk, 'input.paste');
			const context = `paste ${JSON.stringify(junk)} at ${from}-${to} of ${JSON.stringify(doc)}`;
			expectKept(doc, state.doc.toString(), context);
			expect(undone(state).doc.toString()).toBe(doc);
		}
	});

	it('keeps hidden text hidden through a cut and a paste', () => {
		const roll = dice(13);
		for (let round = 0; round < 600; round += 1) {
			const doc = sample(roll);
			const [from, to] = range(roll, doc) as [number, number];
			if (from === to) continue;
			const carried = clipboardText(doc, from, to);
			const cut = replaced(open(doc), from, to, '', 'delete.cut');
			const at = roll(cut.doc.length + 1);
			const pasted = replaced(cut, at, at, carried, 'input.paste');
			const context = `cut ${from}-${to} to ${at} of ${JSON.stringify(doc)}`;
			expectKept(doc, cut.doc.toString(), context);
			const moved = intoABlock(cut.doc.toString(), at) ? carried : '';
			expectKept(doc, pasted.doc.toString(), context, moved);
			expect(undone(undone(pasted)).doc.toString()).toBe(doc);
		}
	});

	it('keeps hidden text hidden through a drag', () => {
		const roll = dice(17);
		for (let round = 0; round < 600; round += 1) {
			const doc = sample(roll);
			const [from, to] = range(roll, doc) as [number, number];
			const at = roll(doc.length + 1);
			if (from === to || (at >= from && at <= to)) continue;
			// As the editor dispatches a drop: the source taken away, the copy put at the target.
			const state = apply(open(doc), {
				changes: [
					{ from, to },
					{ from: at, insert: clipboardText(doc, from, to) }
				],
				userEvent: 'move.drop'
			});
			const context = `drag ${from}-${to} to ${at} of ${JSON.stringify(doc)}`;
			expectKept(
				doc,
				state.doc.toString(),
				context,
				intoABlock(doc, at) ? doc.slice(from, to) : ''
			);
			expect(undone(state).doc.toString()).toBe(doc);
		}
	});

	it('opens nothing with a fence typed by hand, and makes a block of a typed opener', () => {
		const roll = dice(19);
		for (let round = 0; round < 300; round += 1) {
			const doc = sample(roll);
			let at = roll(doc.length + 1);
			let state = open(doc);
			for (const character of roll(2) ? '\n:::' : '\n:::secret') {
				state = replaced(state, at, at, character, 'input.type');
				at = state.selection.main.head;
			}
			expectKept(doc, state.doc.toString(), `typed of ${JSON.stringify(doc)}`);
		}
		let state = open('a\n');
		let at = 2;
		for (const character of ':::secret') {
			state = replaced(state, at, at, character, 'input.type');
			at = state.selection.main.head;
		}
		expect(state.doc.toString()).toBe('a\n:::secret\n\n:::');
		expect(state.selection.main.head).toBe('a\n:::secret\n'.length);
	});
});

/** Text pasted with a block in it that was never closed, every word found nowhere else. */
const OPENED = [
	':::secret\n帀',
	':::gmnote\n帀\n\n幁',
	'幁\n:::secret\n帀',
	':::secret\n帀\n:::\n幁\n:::secret\n庀',
	':::secret\n帀\n',
	'  :::secret  \n帀\n- 庀'
];

describe('a block pasted without its end', () => {
	it('hides what it hid where it came from, and nothing that was there before', () => {
		const roll = dice(23);
		for (let round = 0; round < 600; round += 1) {
			const doc = sample(roll);
			const a = roll(doc.length + 1);
			const b = roll(3) === 0 ? roll(doc.length + 1) : a;
			const [from, to] = a < b ? [a, b] : [b, a];
			const junk = OPENED[roll(OPENED.length)]!;
			const after = replaced(open(doc), from, to, junk, 'input.paste').doc.toString();
			const context = `paste ${JSON.stringify(junk)} at ${from}-${to} of ${JSON.stringify(doc)}`;
			const is = hidden(after);
			for (const character of hidden(junk)) {
				expect(is.has(character), `${context}\n${JSON.stringify(after)}`).toBe(true);
			}
			expectKept(doc, after, context);
		}
	});
});

describe('a picture pasted while it is uploaded', () => {
	const DOC = 'aperto\n:::secret\nnascosto\n:::\nfine';
	const inside = DOC.indexOf('nascosto') + 'nascosto'.length;
	const start = () =>
		EditorState.create({ doc: DOC, extensions: [hiddenGuard, heldPlaces, history()] });
	const held = (from: number, to = from) =>
		apply(start(), { effects: holdPlace.of({ id: 1, from, to }) });
	const land = (state: EditorState) => {
		const { spec, hidden: only } = pictureSpec(state, 1, '/media/x');
		const doc = apply(state, spec).doc.toString();
		const line = doc.indexOf('![');
		const block = hiddenBlocks(doc).some(
			({ open, close }) => line > open.to && line < (close?.from ?? doc.length)
		);
		return { doc, only, block };
	};

	it('lands where it was pasted, whatever was typed and selected meanwhile', () => {
		let state = held(inside);
		state = replaced(state, 0, 0, 'prima ', 'input.type');
		state = apply(state, { selection: { anchor: state.doc.length } });
		expect(land(state)).toMatchObject({ block: true, only: true });
	});

	it('stays only for the GM when its block is shown or cut away before it lands', () => {
		const emptied = replaced(held(inside), 0, DOC.length, '', 'delete.selection');
		expect(land(emptied).only).toBe(true);
	});

	it('is only for the GM when its place is hidden before it lands', () => {
		let state = held(DOC.length);
		state = apply(state, editSpec(toggleHidden(DOC, DOC.length, DOC.length), 'input.hide'));
		expect(land(state)).toMatchObject({ block: true, only: true });
	});

	it('is the players’ too when pasted and landing in the open', () => {
		expect(land(held(0))).toMatchObject({ block: false, only: false });
	});
});

describe('an opener that arrives with its lines, as a phone keyboard sends them', () => {
	for (const event of ['input.type', 'input.type.compose', 'input']) {
		it(`hides what follows it, and what is typed next (${event})`, () => {
			let state = replaced(open('a\n'), 2, 2, ':::secret\n帀', event);
			expect(hidden(state.doc.toString())).toEqual(new Set('帀'));
			const at = state.selection.main.head;
			state = replaced(state, at, at, '幁', 'input.type');
			expect(hidden(state.doc.toString())).toEqual(new Set('帀幁'));
		});
	}

	it('leaves the caret on the empty line of the block when it ends with Enter', () => {
		let state = replaced(open('a\nb'), 2, 2, ':::secret\n', 'input.type');
		const at = state.selection.main.head;
		state = replaced(state, at, at, '帀', 'input.type');
		expect(state.doc.toString()).toBe('a\n:::secret\n帀\n:::\nb');
	});
});

describe('an opener written in a table cell', () => {
	const DOC = '| 丄 |\n| --- |\n| 丅 |\n\n丆';
	const write = (cell: string) =>
		apply(open(DOC), {
			changes: { from: 0, to: DOC.indexOf('\n\n'), insert: `| 丄 |\n| --- |\n| ${cell} |` },
			userEvent: 'input.table'
		}).doc.toString();

	it('hides the table, which has no block inside a cell to hide less', () => {
		const after = write(':::secret 帀');
		expect(hidden(after)).toEqual(new Set('丄帀'));
		expect(stripSecretsForPlayers(after)).toContain('丆');
	});

	it('leaves an ordinary cell alone', () => {
		expect(write('::: 帀')).toBe('| 丄 |\n| --- |\n| ::: 帀 |\n\n丆');
	});
});

describe('the pictures of a passage that is hidden', () => {
	const DOC =
		'![a](/w/u/e/x/media/one)\n\n![b](/w/u/e/x/media/two =33%)\n\n![a](/w/u/e/x/media/one)';
	const hide = (from: number, to: number) =>
		apply(open(DOC), editSpec(toggleHidden(DOC, from, to), 'input.hide')).doc.toString();

	it('are named, unless the players still read them elsewhere', () => {
		const second = DOC.indexOf('![b]');
		expect(picturesHidden(DOC, hide(second, second))).toEqual(['two']);
		expect(picturesHidden(DOC, hide(0, 0))).toEqual([]);
		expect(picturesHidden(DOC, hide(0, DOC.length)).sort()).toEqual(['one', 'two']);
	});
});
