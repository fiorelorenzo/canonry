/**
 * Live decoration for the editor (#105, decision B2 = C: "type markdown, see it decorated
 * as you type"). This is deliberately not `markdown.ts`'s renderer: that one *consumes*
 * markdown syntax and replaces it with real elements, which is right for reading but wrong
 * for editing, since the editor's `<textarea>` still needs the raw source underneath. This
 * module never adds or removes a single character - every character of `source` reappears
 * in the output, just wrapped in styling spans - so the decorated view can sit as a
 * read-only backdrop directly behind a transparent `<textarea>` holding the same text: the
 * two stay pixel-aligned because they are, character for character, the same string.
 *
 * A light heuristic scanner, not a CommonMark parser: it recognises the handful of things
 * the toolbar can insert (bold, italic, heading, quote, list, link, mention) well enough to
 * decorate them while typing. `markdown.ts` remains the one authority on what the text
 * actually means once saved.
 */
import { mentionKey } from '@canonry/lang';
import { FLAG_TINT_OPEN } from '#lib/components/audit/flag-marks.ts';
import type { MentionTarget } from '../../markdown';
import type { NameMark } from './live-links.ts';

// Only `&` and `<` are structurally significant in HTML text content; a bare `>` renders
// identically escaped or not, and leaving it alone keeps this a true identity map onto the
// visible glyph stream, character for character, which the textarea overlay depends on.
function escapeHtml(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

const INLINE_RE =
	/(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[\[[^\]\n]+\]\])|(!\[[^\]\n]*\]\([^)\n]*\))|(\[[^\]\n]+\]\([^)\n]*\))/g;

/** Every name a set of targets resolves, kept with it: drawing happens on every keystroke, and
 * looking each mention up among thousands of entries would not keep up. */
const knownNames = new WeakMap<MentionTarget[], Set<string>>();

function known(targets: MentionTarget[]): Set<string> {
	let names = knownNames.get(targets);
	if (!names) {
		names = new Set(
			targets.flatMap((target) => [
				mentionKey(target.name),
				...target.aliases.map((alias) => mentionKey(alias.text))
			])
		);
		knownNames.set(targets, names);
	}
	return names;
}

/** `text`, which starts at `from` in the source, escaped and with the marks that fall in it.
 * `marks` are in order and do not overlap; a mark cut by some other decoration is drawn in
 * the part that holds it. */
function marked(text: string, from: number, marks: NameMark[]): string {
	// The first mark that ends after `from`: there can be many, and this runs for every run of text.
	let low = 0;
	let high = marks.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (marks[middle]!.end <= from) low = middle + 1;
		else high = middle;
	}
	let out = '';
	let last = 0;
	for (let i = low; i < marks.length && marks[i]!.start < from + text.length; i += 1) {
		const start = Math.max(last, marks[i]!.start - from);
		const end = Math.min(text.length, marks[i]!.end - from);
		out += `${escapeHtml(text.slice(last, start))}<span class="name-${marks[i]!.kind}">${escapeHtml(text.slice(start, end))}</span>`;
		last = end;
	}
	return out + escapeHtml(text.slice(last));
}

function decorateInline(
	text: string,
	targets: MentionTarget[],
	from: number,
	marks: NameMark[]
): string {
	let out = '';
	let last = 0;
	for (const match of text.matchAll(INLINE_RE)) {
		const [whole, bold, italic, mention, image, link] = match;
		const index = match.index ?? 0;
		out += marked(text.slice(last, index), from + last, marks);
		if (bold) {
			out += `<span class="font-bold text-ink">${marked(bold, from + index, marks)}</span>`;
		} else if (italic) {
			out += `<span class="italic text-ink">${marked(italic, from + index, marks)}</span>`;
		} else if (mention) {
			const resolved = known(targets).has(mentionKey(mention.slice(2, -2)));
			const cls = resolved ? 'text-ink line-name' : 'mention-unresolved';
			out += `<span class="${cls}">${escapeHtml(mention)}</span>`;
		} else if (image) {
			// Same treatment as a link (below): image markdown is still just a link's
			// shape with a leading `!`, and the read view already renders it as an
			// `<img>` (markdown.ts's default image rule), so the editor only needs the
			// backdrop to stop looking like broken syntax while it's being typed.
			out += `<span class="text-ink line-name">${escapeHtml(image)}</span>`;
		} else if (link) {
			out += `<span class="text-ink line-name">${escapeHtml(link)}</span>`;
		}
		last = index + whole.length;
	}
	return out + marked(text.slice(last), from + last, marks);
}

const HEADING_RE = /^(#{1,6})(\s+)(.*)$/;
const QUOTE_RE = /^(>\s?)(.*)$/;
const LIST_RE = /^([-*+]\s)(.*)$/;

function decorateLine(
	line: string,
	targets: MentionTarget[],
	from: number,
	marks: NameMark[]
): string {
	/** The rest of the line after a marker of `marker` characters. */
	const after = (marker: number) =>
		decorateInline(line.slice(marker), targets, from + marker, marks);
	const heading = HEADING_RE.exec(line);
	if (heading) {
		const [, hashes, space] = heading;
		return (
			`<span class="font-semibold text-muted">${escapeHtml(hashes)}</span>` +
			escapeHtml(space) +
			`<span class="font-semibold text-ink">${after(hashes.length + space.length)}</span>`
		);
	}
	const quote = QUOTE_RE.exec(line);
	if (quote) {
		const [, marker] = quote;
		return `<span class="italic text-muted">${escapeHtml(marker)}${after(marker.length)}</span>`;
	}
	const list = LIST_RE.exec(line);
	if (list) {
		const [, marker] = list;
		return `<span class="text-muted">${escapeHtml(marker)}</span>${after(marker.length)}`;
	}
	return decorateInline(line, targets, from, marks);
}

/** Decorates every line of `source`. The output, with tags stripped, is `source` again -
 * verified in `decorate.test.ts` - which is what keeps it safe to lay behind the textarea. */
export function decorateMarkdown(
	source: string,
	targets: MentionTarget[],
	marks: NameMark[] = []
): string {
	let from = 0;
	return source
		.split('\n')
		.map((line) => {
			const html = decorateLine(line, targets, from, marks);
			from += line.length + 1;
			return html;
		})
		.join('\n');
}

/** `source` again with `ranges`, in order and apart, on the flag's tint (LOR-1276), or nothing
 * when there is none to draw. It lies behind the backdrop, character for character. */
export function tintMarkdown(
	source: string,
	ranges: readonly { start: number; end: number }[]
): string {
	if (ranges.length === 0) return '';
	let out = '';
	let last = 0;
	for (const { start, end } of ranges) {
		out += `${escapeHtml(source.slice(last, start))}${FLAG_TINT_OPEN}${escapeHtml(source.slice(start, end))}</span>`;
		last = end;
	}
	return out + escapeHtml(source.slice(last));
}
