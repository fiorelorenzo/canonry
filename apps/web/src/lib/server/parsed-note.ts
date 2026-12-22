/**
 * A note's Obsidian syntax as the product's own, so a parser's proposal never shows players what
 * the note hid from its readers (LOR-1691):
 *
 * - `%% comment %%` and `<!-- comment -->` are hidden in Obsidian's reading view, so each becomes
 *   part of a `:::gmnote`.
 * - `[[Target|label]]` shows the label and hides the target. The product has no label syntax, so
 *   the label stays in the text and the link goes into a `:::gmnote` after the paragraph.
 * - An embedded file is left out; an embedded note is linked from a `:::gmnote`.
 *
 * Inside a block already hidden, nothing is nested: the text simply stays there.
 */

/** A file the parser does not read, by the extension an embed names. */
const EMBEDDED_FILE =
	/\.(png|jpe?g|gif|webp|svg|bmp|avif|tiff?|pdf|mp3|wav|ogg|m4a|flac|mp4|webm|mov)$/i;

const COMMENT = /%%([\s\S]*?)(?:%%|$)|<!--([\s\S]*?)(?:-->|$)/g;
const LINK = /(!?)\[\[([^\]\n]+)\]\]/g;
const FENCE_OPEN = /^\s*:::(?:secret|gmnote)\s*$/;
const FENCE_CLOSE = /^\s*:::\s*$/;

export interface ParsedNote {
	text: string;
	/** Embedded files that were left out, as the note names them. */
	embeds: string[];
}

export function readParsedNote(source: string): ParsedNote {
	const embeds: string[] = [];
	const comments: string[] = [];
	// A comment is taken out before anything else, so its own links and line breaks stay with it.
	// An unclosed one hides the rest of the note, as it does in Obsidian.
	const marked = source.replace(COMMENT, (_, percent?: string, html?: string) => {
		comments.push((percent ?? html!).trim().replace(/^(\s*):::/gm, '$1\\:::'));
		return `\uE000${comments.length - 1}\uE000`;
	});

	const out: string[] = [];
	let notes: string[] = [];
	let hidden = false;
	const flush = () => {
		if (notes.length === 0) return;
		out.push(':::gmnote', ...notes, ':::');
		notes = [];
	};
	// One list item each, or Markdown would run them together.
	const note = (text: string) => {
		const item = `- ${text.replace(/\n(?=.)/g, '\n  ')}`;
		if (text && !notes.includes(item)) notes.push(item);
	};

	const links = (line: string, inPlace: boolean) =>
		line.replace(LINK, (_, bang: string, inner: string) => {
			const [rawTarget = '', ...rest] = inner.split(/\\?\|/);
			const [target = '', anchor = ''] = rawTarget.split(/[#^](.*)/);
			const name = target.trim();
			const label = rest.join('|').trim();
			if (bang) {
				if (EMBEDDED_FILE.test(name)) {
					embeds.push(name);
					return '';
				}
				if (inPlace) return `[[${name}]]`;
				note(`[[${name}]]`);
				return '';
			}
			// A link to a heading of the same note has no other entry to name.
			if (!name) return label || anchor.trim();
			if (!label || label.toLowerCase() === name.toLowerCase()) return `[[${name}]]`;
			if (inPlace) return `${label} ([[${name}]])`;
			note(`${label}: [[${name}]]`);
			return label;
		});

	for (const raw of marked.split('\n')) {
		const held: string[] = [];
		const before = notes.length;
		const line = links(raw, hidden).replace(/\uE000(\d+)\uE000/g, (_, index: string) => {
			held.push(links(comments[Number(index)]!, true));
			return '';
		});
		// A fence is judged as it is written out: a comment or an embed on its line is gone by then,
		// and whatever that line hid goes inside the block.
		if ((hidden ? FENCE_CLOSE : FENCE_OPEN).test(line)) {
			const own = [...notes.splice(before), ...held].filter(Boolean);
			if (hidden) out.push(...own, line.trim());
			else {
				flush();
				out.push(line.trim(), ...own);
			}
			hidden = !hidden;
			continue;
		}
		if (hidden) {
			out.push([line, ...held].filter(Boolean).join(' '));
			continue;
		}
		held.forEach(note);
		if (line.trim()) out.push(line.trimEnd());
		else {
			flush();
			out.push('');
		}
	}
	flush();
	return {
		text: out
			.join('\n')
			.replace(/\n{3,}/g, '\n\n')
			.trim(),
		embeds
	};
}
