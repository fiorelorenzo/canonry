/**
 * The editor's own logic that needs no DOM (#105, decision B2 = C): the mention trigger, its
 * matches and its keys, and the Markdown of an inserted image.
 */
import type { ImageWidthPercent, MentionTarget } from '../../markdown';

export interface TextEdit {
	source: string;
	selectionStart: number;
	selectionEnd: number;
}

/** `![alt](url)`; a selection becomes the alt text, with a default when there is none. `url` is
 * already known when this runs: the picker resolves an asset (or a freshly generated one) before
 * this is ever called - so the markdown is complete on insert and the caret lands just past
 * it, ready for the next sentence, rather than parked inside an argument still to be typed.
 *
 * `widthPercent` is R9's addition (#384): omitted or `null`, the body carries no size
 * suffix at all, exactly as before this existed; one of the three widths
 * `ImageInsertDialog.svelte` offers writes `=NN%` into the token so the width lives in the
 * body itself, alongside the image, rather than beside it in a second place. */
export function insertImage(
	source: string,
	start: number,
	end: number,
	url: string,
	widthPercent?: ImageWidthPercent | null
): TextEdit {
	const alt = source.slice(start, end) || 'image';
	const before = source.slice(0, start);
	const after = source.slice(end);
	const suffix = widthPercent ? ` =${widthPercent}%` : '';
	const markdown = `![${alt}](${url}${suffix})`;
	const next = before + markdown + after;
	const caret = start + markdown.length;
	return { source: next, selectionStart: caret, selectionEnd: caret };
}

/** An in-progress, unterminated mention: the trigger characters plus whatever has been
 * typed since, with the caret still inside it. */
export interface MentionTrigger {
	kind: '[[' | '@';
	/** Index of the trigger's first character. */
	start: number;
	query: string;
}

/** Scans backward from `caret` for a `[[` or `@` that has not yet been closed. `@` breaks
 * on whitespace (Slack/Notion/Linear muscle memory, per B2's own recommendation); `[[`
 * breaks only on a newline or on `]]`, since a mention name can contain a space. */
export function findActiveTrigger(source: string, caret: number): MentionTrigger | null {
	const upToCaret = source.slice(0, caret);

	const bracket = upToCaret.lastIndexOf('[[');
	if (bracket !== -1) {
		const between = upToCaret.slice(bracket + 2);
		if (!between.includes(']]') && !between.includes('\n')) {
			// A caret inside a name already linked is editing it, not writing a new one.
			const close = source.indexOf(']]', caret);
			const next = source.indexOf('[[', caret);
			const linked =
				close !== -1 && (next === -1 || close < next) && !source.slice(caret, close).includes('\n');
			return linked ? null : { kind: '[[', start: bracket, query: between };
		}
	}

	const at = upToCaret.lastIndexOf('@');
	if (at !== -1) {
		const between = upToCaret.slice(at + 1);
		if (!/[\s[\]]/.test(between)) {
			return { kind: '@', start: at, query: between };
		}
	}

	return null;
}

/** Ranks candidates for a mention query: a name or alias that starts with the query first,
 * then anything that merely contains it, alphabetically within each group. An alias counts
 * in whichever language it is in (LOR-1232): typing "il ratto" finds the inn whose English
 * name is "The Gilded Rat". */
export function matchTargets(targets: MentionTarget[], query: string, limit = 8): MentionTarget[] {
	const q = query.trim().toLowerCase();
	const nameOf = (target: MentionTarget) => target.name.toLowerCase();
	const candidates = q
		? targets.filter(
				(target) =>
					nameOf(target).includes(q) ||
					target.aliases.some((alias) => alias.text.toLowerCase().includes(q))
			)
		: targets;
	const startsWith = (target: MentionTarget) =>
		nameOf(target).startsWith(q) ||
		target.aliases.some((alias) => alias.text.toLowerCase().startsWith(q));

	return candidates
		.slice()
		.sort((a, b) => {
			const aStarts = startsWith(a) ? 0 : 1;
			const bStarts = startsWith(b) ? 0 : 1;
			if (aStarts !== bStarts) return aStarts - bStarts;
			return a.name.localeCompare(b.name);
		})
		.slice(0, limit);
}

export type MentionMenuKey = 'ArrowDown' | 'ArrowUp' | 'Enter' | 'Tab' | 'Escape';

export type MentionMenuAction =
	| { type: 'move'; index: number }
	| { type: 'accept'; index: number }
	| { type: 'close' }
	| { type: 'ignore' };

/** Pure keyboard reducer for the mention menu: given the key pressed, which row is
 * currently highlighted, and how many rows the menu holds, decides what happens next.
 * Kept separate from the DOM so every key is tested directly rather than only reachable
 * through a mounted component - a menu only usable with the mouse fails B2's own point,
 * since `@` exists next to `[[` specifically for people who type. */
export function mentionMenuKeyAction(
	key: MentionMenuKey,
	highlightedIndex: number,
	matchCount: number
): MentionMenuAction {
	if (key === 'Escape') return { type: 'close' };
	if (matchCount === 0) return { type: 'ignore' };
	if (key === 'ArrowDown') return { type: 'move', index: (highlightedIndex + 1) % matchCount };
	if (key === 'ArrowUp')
		return { type: 'move', index: (highlightedIndex - 1 + matchCount) % matchCount };
	// Enter and Tab both accept. Tab is worth capturing too: it is the ordinary way to
	// leave a text field, and letting it escape the textarea instead of confirming the
	// highlighted match would be the same mouse-only failure Enter had.
	return { type: 'accept', index: highlightedIndex };
}
