/**
 * LOR-2284: the recap page's reading of what a recording proposed: what each card would add, the
 * part of it kept from players, the recap's own sentences, and the moment each belongs to.
 */

import { pointsAt } from '@canonry/lang';

export interface Quote {
	atMs: number;
	who: string;
	text: string;
}

export interface Moment {
	atMs: number;
}

/** What an update adds to its entry: `after` without the text the entry already had. */
export function addedBy(before: string, after: string): { head: string; added: string } {
	const head = before.trimEnd();
	return after.startsWith(head)
		? { head, added: after.slice(head.length).trim() }
		: { head: '', added: after.trim() };
}

const GM_BLOCK = /:::gmnote\n([\s\S]*?)\n:::/g;

/** A text with its GM blocks apart, each of their lines one entry. */
export function splitGm(text: string): { open: string; gm: string[] } {
	const gm = [...text.matchAll(GM_BLOCK)].flatMap((block) =>
		block[1]!
			.split('\n')
			.map((line) => line.replace(/^- /, '').trim())
			.filter(Boolean)
	);
	return { open: text.replace(GM_BLOCK, '').trim(), gm };
}

const gmBlock = (lines: readonly string[]) =>
	lines.length ? `:::gmnote\n${lines.map((line) => `- ${line}`).join('\n')}\n:::` : '';

/** The text again, as an accept writes it: what was there, what is added, the GM's block. */
export function compose(head: string, open: string, gm: readonly string[]): string {
	return [head, open.trim(), gmBlock(gm)].filter(Boolean).join('\n\n');
}

const HEADING = /^##\s+(?:Recap|Riassunto)(?: \d+)?\s*$/m;

/** The recap's own sentences in what a session entry would gain, and its heading. */
export function recapSentences(added: string): { heading: string | null; lines: string[] } {
	const found = HEADING.exec(added);
	if (!found) return { heading: null, lines: [] };
	const lines: string[] = [];
	for (const line of added.slice(found.index + found[0].length).split('\n')) {
		if (line.startsWith('- ')) lines.push(line.slice(2).trim());
		else if (line.trim()) break;
	}
	return { heading: found[0].replace(/^##\s+/, '').trim(), lines };
}

/** A part of a session's entry as the reveal offers it. */
interface Part {
	kind: 'heading' | 'sentence';
	key: string;
	text: string;
	fence?: unknown;
	known: boolean;
}

/**
 * What publishing a recap gives: the sentences under its heading that players lack, less those
 * that may give the plot away, which stay unticked as in the reveal sheet (`left` counts them).
 * Null when the entry has no such heading.
 */
export function publishable(
	parts: readonly Part[],
	heading: string,
	plot: string[]
): { sentences: string[]; headings: string[]; left: number } | null {
	const start = parts.findIndex((part) => part.kind === 'heading' && part.text === heading);
	if (start < 0) return null;
	const sentences: string[] = [];
	let left = 0;
	for (const part of parts.slice(start + 1)) {
		if (part.kind === 'heading') break;
		if (part.fence !== null || part.known) continue;
		if (pointsAt(part.text, plot)) left++;
		else sentences.push(part.key);
	}
	const found = parts[start]!;
	return { sentences, headings: found.known ? [] : [found.key], left };
}

/** The added text with its recap rewritten: one sentence per line, names kept as mentions. */
export function withRecap(open: string, sentences: string): string {
	const { heading, lines } = recapSentences(open);
	if (!heading) return sentences.trim();
	const named = lines.flatMap((line) => [...line.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1]!));
	const written = new Set<string>();
	const next = sentences
		.split('\n')
		.map((line) => line.replace(/^\s*-\s*/, '').trim())
		.filter(Boolean)
		.map((line) => {
			let text = line;
			for (const name of new Set(named)) {
				const at = text.indexOf(name);
				if (at < 0 || written.has(`${name}\n${line}`)) continue;
				if (text.slice(0, at).endsWith('[[')) continue;
				written.add(`${name}\n${line}`);
				text = `${text.slice(0, at)}[[${name}]]${text.slice(at + name.length)}`;
			}
			return `- ${text}`;
		});
	return `## ${heading}\n\n${next.join('\n')}`;
}

/** A sentence as the GM reads it: no mention brackets. */
export const plain = (text: string) => text.replaceAll('[[', '').replaceAll(']]', '');

/** Which moment each thing belongs to: the first whose sentence names it, else the last one
 * that began by then. */
export function byMoment<T extends Moment & { name?: string | undefined }>(
	moments: readonly (Moment & { sentence?: string })[],
	things: readonly T[]
): T[][] {
	const groups: T[][] = moments.map(() => []);
	if (moments.length === 0) return groups;
	const said = moments.map((moment) => moment.sentence?.toLocaleLowerCase() ?? '');
	for (const thing of [...things].sort((a, b) => a.atMs - b.atMs)) {
		const name = thing.name?.toLocaleLowerCase();
		let at = name ? said.findIndex((sentence) => sentence.includes(name)) : -1;
		if (at < 0) {
			at = 0;
			for (let i = 0; i < moments.length; i++) if (moments[i]!.atMs <= thing.atMs) at = i;
		}
		groups[at]!.push(thing);
	}
	return groups;
}

/** Minutes a recap takes, near enough: eight minutes of sound were written in half a minute. */
export const writingMinutes = (seconds: number) => Math.max(1, Math.ceil(seconds / 2400));
