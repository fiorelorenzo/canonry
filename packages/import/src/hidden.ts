/**
 * What a document keeps from players, told apart from what it shows (LOR-1988, guardrail 6).
 * The import loop reads the two apart: a model is given the document with the hidden passages
 * blanked, so what it writes in the open cannot come from them, and is then asked what the
 * hidden passages add, which the runner writes under a GM note.
 */
import { splitSecretBlocks, stripSecretsForPlayers } from '@canonry/lang';
import { normalizeForMatching } from './matching.js';

/** A carriage return alone ends a line too. Replaced one for one, so offsets stay. */
const lines = (text: string) => text.replace(/\r(?!\n)/g, '\n');

/** The names a file goes by: its own, the heading that opens it and the one its export gives
 * it, as matching compares names. */
export function fileNames(path: string, source: string | undefined, exportName?: string): string[] {
	const stem = path
		.split('/')
		.pop()!
		.replace(/\.[A-Za-z][A-Za-z0-9]{0,7}$/, '');
	const heading = /^#\s+(.+)$/m.exec(lines(source ?? ''))?.[1] ?? '';
	return [stem, heading, exportName ?? ''].filter(Boolean).map(normalizeForMatching);
}

/** A pattern for the writer's own comments (Obsidian's `%%` and HTML's). One that matches
 * nothing where comments are not the writer's: in an HTML export they are the exporter's. */
export function commentsIn(path: string): RegExp {
	return /\.(md|markdown|mdx|txt)$|(^|\/)[^./]+$/i.test(path)
		? /%%[\s\S]*?(%%|$)|<!--[\s\S]*?(-->|$)/g
		: /(?!)/g;
}

/** Whether the frontmatter keeps the whole note to the GM. */
export function isWhollyHidden(text: string): boolean {
	const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(lines(text))?.[1] ?? '';
	return /^visibility:[ \t]*["']?gm_only/m.test(frontmatter);
}

export interface HiddenPassage {
	/** Offsets into the document. */
	start: number;
	end: number;
	text: string;
}

const blank = (text: string) => text.replace(/[^\r\n]/g, ' ');

/** The words of the passages, without the comment marks around them. */
/** A GM note holding `text`. A line of it that would end the note early is escaped. */
export function gmNote(text: string): string {
	return `:::gmnote\n${text.replace(/^([ \t]*):::/gm, '\\:::')}\n:::`;
}

/** What a document marks as not for players: all of it (a Kanka entry that is private, a note
 * whose frontmatter says `visibility: gm_only`), or passages of it (a `:::secret` or
 * `:::gmnote` block, or in a Markdown or text file an Obsidian `%%` or HTML comment: in an HTML
 * export a comment is the exporter's own). `open` is what players may be shown of a document that
 * keeps something, and null for one that keeps nothing. */
export function sourcePrivacy(
	kanka: { isPrivate?: boolean } | null,
	path: string,
	source: string | undefined
): { whole: boolean; open: string | null } {
	if (kanka?.isPrivate) return { whole: true, open: '' };
	const text = (source ?? '').replace(/\r\n?/g, '\n');
	if (isWhollyHidden(text)) return { whole: true, open: '' };
	const segments = splitSecretBlocks(text);
	const comments = commentsIn(path);
	if (segments.every((segment) => segment.kind === 'body') && text.search(comments) === -1) {
		return { whole: false, open: null };
	}
	return { whole: false, open: stripSecretsForPlayers(text).replace(comments, '') };
}

export function passagesText(passages: readonly HiddenPassage[]): string {
	return passages
		.map((passage) => passage.text.replace(/^(%%|<!--)|(%%|-->)$/g, '').trim())
		.join('\n\n');
}

/** The document with every secret block, GM note and comment blanked, not cut, so that an offset
 * into `open` is the same offset into `text`, and what was taken out. */
export function splitHidden(
	path: string,
	source: string
): { open: string; hidden: HiddenPassage[] } {
	const text = lines(source);
	const hidden: HiddenPassage[] = [];
	let open = '';
	let done = 0;
	for (const segment of splitSecretBlocks(text)) {
		if (segment.kind === 'body') continue;
		// The fence lines go with the block: the line before its content, and the closing one. A
		// sentence written as a secret has none, and goes alone.
		const from = segment.written ? segment.start : text.lastIndexOf('\n', segment.start - 2) + 1;
		const closing = segment.written ? segment.end : text.indexOf('\n', segment.end + 1);
		const to = closing === -1 ? text.length : closing;
		open += text.slice(done, from) + blank(text.slice(from, to));
		done = to;
		hidden.push({ start: segment.start, end: segment.end, text: segment.text });
	}
	open += text.slice(done);
	open = open.replace(commentsIn(path), (comment: string, ...rest: unknown[]) => {
		const start = rest.at(-2) as number;
		hidden.push({ start, end: start + comment.length, text: comment });
		return blank(comment);
	});
	return {
		open,
		hidden: hidden.filter((passage) => passage.text.replace(/[%<!\->\s]/g, '') !== '')
	};
}
