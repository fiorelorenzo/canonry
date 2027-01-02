/**
 * An answer as the blocks it is drawn in (LOR-2278): paragraphs and lists, with bold, the
 * entries they name and the ways into the app the server wrote. Only that much Markdown is read,
 * and a link only into the app: anything else is shown as written.
 */
import { contractArticles, type Locale } from '@canonry/lang';
import type { NameIndex } from '#lib/components/entry/live-links.ts';
import { answerParts, type AnswerPart } from './answer-parts.ts';

export interface InlinePart extends AnswerPart {
	strong?: boolean;
	/** A way into the app, without its leading slash. */
	href?: string;
}

export type AnswerBlock =
	| { kind: 'p'; lines: InlinePart[][] }
	| { kind: 'ul' | 'ol'; start: number; lines: InlinePart[][] };

const INLINE = /\*\*(.+?)\*\*|\[([^\]\n]+)\]\(\/(w\/[^)\s]+)\)/g;
const ITEM = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/;

function inline(text: string, index: NameIndex, strong = false): InlinePart[] {
	const parts: InlinePart[] = [];
	const prose = (run: string) => {
		// A `**` with no partner, as while the answer is still arriving, is not shown.
		for (const part of answerParts(run.replaceAll('**', ''), index)) {
			parts.push(strong ? { ...part, strong } : part);
		}
	};
	let from = 0;
	for (const found of text.matchAll(INLINE)) {
		prose(text.slice(from, found.index));
		const [whole, bold, label, href] = found;
		if (bold !== undefined) parts.push(...inline(bold, index, true));
		// An entry the server linked is drawn as an entry named in the text is.
		else parts.push({ text: label!, href, slug: /\/e\/([^/?#]+)$/.exec(href!)?.[1] });
		from = found.index + whole.length;
	}
	prose(text.slice(from));
	return parts;
}

/** What stands between quotation marks is somebody's stored words and is left as it is. */
const QUOTED = /(“[^”\n]*”|«[^»\n]*»|"[^"\n]*")/;

const contracted = (answer: string): string =>
	answer
		.split(QUOTED)
		.map((part, i) => (i % 2 === 1 ? part : contractArticles(part)))
		.join('');

export function answerBlocks(answer: string, index: NameIndex, locale: Locale): AnswerBlock[] {
	const blocks: AnswerBlock[] = [];
	/** A blank line came since the last one: the next starts a block of its own. */
	let parted = true;
	for (const raw of (locale === 'it' ? contracted(answer) : answer).split('\n')) {
		const line = raw.replace(/^\s*#{1,6}\s+(.*)$/, '**$1**').replace(/^\s*>\s?/, '');
		if (line.trim() === '') {
			parted = true;
			continue;
		}
		const item = ITEM.exec(line);
		const kind = item ? (item[1] === undefined ? 'ul' : 'ol') : 'p';
		let block = parted ? undefined : blocks.at(-1);
		if (block?.kind !== kind) {
			block =
				kind === 'p' ? { kind, lines: [] } : { kind, start: Number(item![1] ?? 1), lines: [] };
			blocks.push(block);
		}
		parted = false;
		block.lines.push(inline(item ? item[2]! : line, index));
	}
	return blocks;
}

/** An answer as it is copied: the words, without the marks that only draw them. */
export const answerAsText = (answer: string): string =>
	answer.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[([^\]\n]+)\]\(\/w\/[^)\s]+\)/g, '$1');
