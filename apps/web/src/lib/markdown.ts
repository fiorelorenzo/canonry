/**
 * The one markdown renderer for canon prose (#105, decision B2 = C).
 *
 * Markdown is the stored form, full stop: `apps/web/src/lib/components/entry` never
 * hands this module anything but the raw text an entity's `body` column holds, and gets
 * back HTML meant only for display. `html: false` means raw HTML in that text is escaped
 * rather than trusted, because canon prose comes from imports and from the Loremaster as
 * well as from a GM's own typing, and none of those three sources gets to inject markup.
 *
 * The one extension beyond CommonMark is `[[Name]]`, a mention: SPEC 6.6 says an imported
 * Obsidian vault is full of this syntax already, so the renderer has to understand it
 * rather than only the editor. A mention resolves against the entities that already exist
 * in the same universe, by canonical name or by alias (`entity.aliases[]`, SPEC 4.2). An
 * unresolved mention renders visibly unresolved rather than as a dead `<a href="#">`,
 * because B2's own artifact makes that state part of the design, not an error case to
 * hide.
 */
import MarkdownIt from 'markdown-it';
import type { Env, Token } from 'markdown-it';
import {
	mentionKey,
	resolveMentionName,
	withoutArticle,
	plainWords,
	stripMentionSyntax,
	type MentionTarget
} from '@canonry/lang';
import {
	GLYPH_SIZE,
	GLYPH_STROKE,
	KIND_GLYPH,
	KIND_SHAPE,
	glyphDrop,
	type MapKind
} from '@canonry/map';
import { knownNames, type NameIndex } from '#lib/components/entry/live-links.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';

/** Re-exported from `@canonry/lang` (#545): `packages/copilot`'s Ask needed the same
 * strip for its AI-off answer, which cannot import from `apps/web`, so the definition
 * moved there and this file keeps its own many existing `stripMentionSyntax` imports
 * working unchanged. See that module's own doc for the full reasoning. */
export { resolveMentionName, stripMentionSyntax, type MentionTarget };

/** A target that also says which kind it is: a mention of it then carries the kind's token
 * (LOR-2237, LV2). */
export type KindedTarget = MentionTarget & { kind?: MapKind };

/** The token beside a name: the same shape, colour and glyph as `KindSymbol` and the map. */
export function kindToken(kind: MapKind): string {
	const at = -GLYPH_SIZE / 2;
	return `<svg class="mention-token" style="color:var(--color-kind-${kind})" viewBox="-24 -24 48 48" aria-hidden="true"><path d="${KIND_SHAPE[kind]}" fill="currentColor"/><path d="${KIND_GLYPH[kind]}" transform="translate(${at} ${at + glyphDrop(kind)}) scale(${GLYPH_SIZE / 24})" fill="none" stroke="var(--color-on-kind)" stroke-width="${GLYPH_STROKE}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/** Which route tree a render call is for. `'gm'` is `/w/**`, session and universe
 * membership required; `'public'` is `/p/**`, open to anyone with the link. A mention's
 * href depends on this, because a link built for one surface is either a sign-in wall
 * (`'gm'` href shown to a signed-out player) or a route that does not exist on the other
 * (#159, guardrail 6: never a link off a public page into the GM surface). `'table'` is an entry
 * opened from the table (LOR-1796): its links open the next entry the same way, and a name no
 * entry goes by stays plain. */
export type MentionSurface = 'gm' | 'public' | 'table';

interface MentionEnv extends Env {
	universeSlug: string;
	targets: MentionTarget[];
	surface: MentionSurface;
	/** The language of the entry the text is in, when the caller knows it: only a tie-breaker
	 * between two entries that both go by a name (`resolveMentionName`). */
	language?: string | null;
	/** The interface's language, for the few words the renderer writes itself. */
	locale?: Locale;
	/** Given, a name written without `[[ ]]` is a link too, so that an entry made after the text,
	 * or a name it has since got, is linked where the text already names it. Nothing is rewritten. */
	plain?: PlainNames;
}

export interface PlainNames {
	index: NameIndex;
	/** The entry whose own text this is: it never links to itself. */
	self: string;
}

// One markdown-it instance for the process. Rules are registered once at module load;
// per-render state (which universe, which entities resolve) travels through markdown-it's
// own `env` parameter instead of paying for a fresh instance, and a fresh rule
// registration, on every entry page render.
const md = new MarkdownIt({
	html: false,
	linkify: false,
	typographer: false
});

md.inline.ruler.before('link', 'mention', (state, silent) => {
	const src = state.src;
	const start = state.pos;
	if (src.charCodeAt(start) !== 0x5b || src.charCodeAt(start + 1) !== 0x5b) return false;
	const end = src.indexOf(']]', start + 2);
	if (end === -1) return false;
	const name = src.slice(start + 2, end).trim();
	if (!name) return false;
	if (!silent) {
		const env = state.env as MentionEnv;
		const token = state.push('mention', '', 0);
		token.content = name;
		token.meta = { target: resolveMentionName(name, env.targets, env.language) };
	}
	state.pos = end + 2;
	return true;
});

// Every table a GM wrote is drawn the same way (`.md-table` in layout.css) and scrolls on its own.
md.renderer.rules.table_open = () => '<div class="md-table"><table>\n';
md.renderer.rules.table_close = () => '</table></div>\n';

interface MentionTokenMeta {
	target?: KindedTarget;
}

md.core.ruler.push('plain_names', (state) => {
	const env = state.env as MentionEnv;
	if (!env.plain) return;
	const { index, self } = env.plain;
	for (const block of state.tokens) {
		if (block.type !== 'inline' || !block.children) continue;
		let linked = 0;
		const children: Token[] = [];
		for (const child of block.children) {
			if (child.type === 'link_open') linked += 1;
			else if (child.type === 'link_close') linked -= 1;
			const found =
				child.type === 'text' && linked === 0 ? knownNames(child.content, index, self) : [];
			if (found.length === 0) {
				children.push(child);
				continue;
			}
			let at = 0;
			const text = (to: number) => {
				if (to <= at) return;
				const part = new state.Token('text', '', 0);
				part.content = child.content.slice(at, to);
				part.level = child.level;
				children.push(part);
			};
			for (const name of found) {
				if (name.slug === null) continue;
				text(name.start);
				const mention = new state.Token('mention', '', 0);
				mention.content = child.content.slice(name.start, name.end);
				mention.level = child.level;
				mention.meta = { target: env.targets.find((target) => target.slug === name.slug) };
				children.push(mention);
				at = name.end;
			}
			text(child.content.length);
		}
		block.children = children;
	}
});

md.renderer.rules.mention = (tokens: Token[], idx: number, _options, env) => {
	const token = tokens[idx];
	// markdown-it types `Token.meta` as `any`; this reads back exactly the shape the rule
	// above just wrote onto this token, in the same render pass.
	const meta = token.meta as MentionTokenMeta;
	const target = meta.target;
	const mentionEnv = env as MentionEnv;
	const label = md.utils.escapeHtml(token.content);
	if (target) {
		const universeSlug = md.utils.escapeHtml(mentionEnv.universeSlug);
		const slug = md.utils.escapeHtml(target.slug);
		// `targets` on the public surface is always `publicMentionTargets`'s result
		// (`#lib/server/players.ts`'s `loadPublicEntity`, `@canonry/db`'s own doc comment
		// on that query) - the one place "is this entity public" is decided, gm_only
		// excluded there and nowhere re-checked here. A target present in `targets` at
		// all is therefore public by construction; this rule never re-derives that.
		const href =
			mentionEnv.surface === 'public'
				? `/p/${universeSlug}/${slug}`
				: mentionEnv.surface === 'table'
					? `/w/${universeSlug}/table/e/${slug}`
					: `/w/${universeSlug}/e/${slug}`;
		// `data-entry-slug` (#429, T2 round fifteen): the one marker `MentionPreview.svelte`
		// keys its trigger anchors off, so a link that names an entity previews wherever it
		// sits - inside rendered prose here, and on the sidebar's Recents links, which build
		// the same attribute by hand since they never pass through this renderer at all. The
		// class stays too, styling only: `EntryProse.svelte`'s `a.mention` rule reads it,
		// this attribute is the only thing any script reads.
		if (!target.kind) {
			return `<a href="${href}" class="mention line-name" data-entry-slug="${slug}">${label}</a>`;
		}
		// A short name stays on one line; a long one breaks, and its token never ends a line
		// without the first word.
		const space = token.content.length > 24 ? label.indexOf(' ') : -1;
		const first = space === -1 ? label : label.slice(0, space);
		return `<a href="${href}" class="mention line-name" data-entry-slug="${slug}" data-kind="${target.kind}"><span class="whitespace-nowrap">${kindToken(target.kind)}${first}</span>${space === -1 ? '' : label.slice(space)}</a>`;
	}
	// A player gets the words alone. A target left out of `targets` (GM-only, or not discovered)
	// resolves here exactly like a name nobody has written up, and a mark would say there may be
	// an entry behind it (#159, guardrail 6).
	if (mentionEnv.surface === 'public') return label;
	// B2: for the GM, unresolved stays visibly unresolved, so nobody reads a missing entity as if
	// it were confirmed canon. Where the GM reads it leads to writing that entry (LOR-1597), and
	// where the GM is writing it is plain text.
	const title = `title="${messages(mentionEnv.locale ?? 'en').entry.prose.noEntryNamed(label)}"`;
	if (mentionEnv.surface !== 'gm') {
		return `<span class="mention mention-unresolved" ${title}>${label}</span>`;
	}
	const newHref = `/w/${md.utils.escapeHtml(mentionEnv.universeSlug)}/entries/new?name=${encodeURIComponent(token.content)}`;
	return `<a href="${newHref}" class="mention mention-unresolved" ${title}>${label}</a>`;
};

/**
 * R9, round thirteen (#384): an inserted image can carry a width, `![alt](/path =50%)` -
 * markdown-it's own image-resize convention, restricted to a bare percentage.
 * `matchImageToken` is the one definition of that grammar: the inline rule just below uses
 * it to decide whether an `<img>` gets a `style="width:…"`, and the writing editor
 * (`live-editor.ts`) uses the same function to find and draw a token in the raw body - one
 * grammar, so rendering and editing can never disagree about what counts as a sized image.
 *
 * Deliberately simpler than CommonMark's own image grammar: no title, no reference form, no
 * escaped brackets in the alt text - nothing this app ever writes uses any of those. Anything this
 * function does not recognise, including a malformed size suffix, returns `null`; the
 * inline rule then defers entirely to markdown-it's own `image` rule, so an ordinary image
 * and a botched suffix alike render exactly as they did before this existed - a malformed
 * suffix is inert rather than a broken link.
 */
export interface ParsedImageToken {
	/** Index just past the closing `)`, in whatever string `text` was. */
	end: number;
	alt: string;
	url: string;
	/** 1-100 when a well-formed `=NN%` suffix was present, already clamped into range;
	 * `null` when there was no suffix at all. Never the *unclamped* number - nothing
	 * downstream should have to re-derive the bound this module already enforces, because
	 * a percentage written into canon prose is never trusted to be in range on its own. */
	widthPercent: number | null;
}

export const IMAGE_WIDTH_MIN = 1;
export const IMAGE_WIDTH_MAX = 100;

/** The three widths `ImageInsertDialog.svelte` and the writing editor offer - a measure,
 * never a pixel value: "the measure is responsive and a pixel value is a promise the
 * layout cannot keep." A third and two thirds round to the nearest percentage point. */
export const IMAGE_WIDTH_PERCENTS = [33, 67, 100] as const;
export type ImageWidthPercent = (typeof IMAGE_WIDTH_PERCENTS)[number];

export function clampImageWidthPercent(percent: number): number {
	return Math.min(IMAGE_WIDTH_MAX, Math.max(IMAGE_WIDTH_MIN, Math.round(percent)));
}

export function matchImageToken(
	text: string,
	start: number,
	maxEnd: number = text.length
): ParsedImageToken | null {
	if (text.charCodeAt(start) !== 0x21 /* ! */ || text.charCodeAt(start + 1) !== 0x5b /* [ */) {
		return null;
	}
	const altEnd = text.indexOf(']', start + 2);
	if (altEnd < 0 || altEnd >= maxEnd || text.charCodeAt(altEnd + 1) !== 0x28 /* ( */) return null;
	const alt = text.slice(start + 2, altEnd);

	let pos = altEnd + 2;
	const urlStart = pos;
	while (pos < maxEnd) {
		const code = text.charCodeAt(pos);
		if (code === 0x20 || code === 0x09 || code === 0x28 || code === 0x29 || code === 0x0a) break;
		pos++;
	}
	if (pos === urlStart) return null; // `![alt]()` - no destination
	const url = text.slice(urlStart, pos);

	const wsStart = pos;
	while (pos < maxEnd && (text.charCodeAt(pos) === 0x20 || text.charCodeAt(pos) === 0x09)) pos++;

	let widthPercent: number | null = null;
	if (pos > wsStart) {
		// Whitespace before the close paren means either a size suffix or nothing this
		// syntax recognises - anything other than `=NN%` here is malformed, not sized.
		if (text.charCodeAt(pos) !== 0x3d /* = */) return null;
		const digitsStart = pos + 1;
		let digitsEnd = digitsStart;
		while (
			digitsEnd < maxEnd &&
			text.charCodeAt(digitsEnd) >= 0x30 &&
			text.charCodeAt(digitsEnd) <= 0x39
		) {
			digitsEnd++;
		}
		if (digitsEnd === digitsStart || text.charCodeAt(digitsEnd) !== 0x25 /* % */) return null;
		widthPercent = clampImageWidthPercent(Number(text.slice(digitsStart, digitsEnd)));
		pos = digitsEnd + 1;
	}

	if (pos >= maxEnd || text.charCodeAt(pos) !== 0x29 /* ) */) return null;
	return { end: pos + 1, alt, url, widthPercent };
}

/** Every image URL referenced anywhere in `source`'s markdown, in document order -
 * issue #385: what a delete confirms against before removing a `media_asset` row, so
 * a body pointing at a missing image (a broken reference nobody can fix without also
 * knowing to re-type the alt text) never happens. Shares `matchImageToken` with
 * the writing editor - same grammar, so a delete and a render can never disagree about what the body
 * still points at. */
export function imageUrlsIn(source: string): string[] {
	const urls: string[] = [];
	for (let i = 0; i < source.length; i++) {
		if (source.charCodeAt(i) !== 0x21 /* ! */) continue;
		const matched = matchImageToken(source, i);
		if (matched) urls.push(matched.url);
	}
	return urls;
}

md.inline.ruler.before('image', 'sized-image', (state, silent) => {
	const matched = matchImageToken(state.src, state.pos, state.posMax);
	// No suffix at all: defer to the core `image` rule so an ordinary `![alt](url)`
	// renders exactly as it always has - this rule exists only for the sized case.
	if (!matched || matched.widthPercent === null) return false;
	const href = state.md.normalizeLink(matched.url);
	if (!state.md.validateLink(href)) return false;

	if (!silent) {
		const tokens: Token[] = [];
		state.md.inline.parse(matched.alt, state.md, state.env, tokens);
		const token = state.push('image', 'img', 0);
		token.attrs = [
			['src', href],
			['alt', ''],
			['style', `width:${matched.widthPercent}%`]
		];
		token.children = tokens;
		token.content = matched.alt;
	}
	state.pos = matched.end;
	return true;
});

/** A run of text as the reading view parses it: the words it draws and every address in it, so
 * that what is said of it and where it leads cannot disagree (LOR-2279). */
export function inlineRead(text: string): {
	words: string;
	links: string[];
	pictures: string[];
} {
	const env: MentionEnv = { universeSlug: '', targets: [], surface: 'public' };
	const links: string[] = [];
	const pictures: string[] = [];
	let words = '';
	for (const token of md.parseInline(text, env)[0]?.children ?? []) {
		if (token.type === 'text' || token.type === 'code_inline') words += token.content;
		else if (token.type === 'softbreak' || token.type === 'hardbreak') words += ' ';
		else if (token.type === 'mention') words += stripMentionSyntax(`[[${token.content}]]`);
		else if (token.type === 'link_open') links.push(String(token.attrGet('href')));
		// A picture is drawn, never said.
		else if (token.type === 'image') pictures.push(String(token.attrGet('src')));
	}
	return { words: words.replace(/\s+/g, ' ').trim(), links, pictures };
}

/** Full block render: paragraphs, headings, lists, the lot. Used for the entry read view. */
export function renderMarkdown(
	source: string,
	universeSlug: string,
	targets: MentionTarget[],
	surface: MentionSurface,
	language?: string | null,
	locale?: Locale,
	plain?: PlainNames
): string {
	return md.render(source, {
		universeSlug,
		targets,
		surface,
		language,
		locale,
		plain
	} satisfies MentionEnv);
}

/** Inline-only render, no block wrapper. Used for the highlight splice below and anywhere
 * a caller already owns the surrounding block element. */
export function renderMarkdownInline(
	source: string,
	universeSlug: string,
	targets: MentionTarget[],
	surface: MentionSurface,
	language?: string | null,
	locale?: Locale,
	plain?: PlainNames
): string {
	return md.renderInline(source, {
		universeSlug,
		targets,
		surface,
		language,
		locale,
		plain
	} satisfies MentionEnv);
}

/** A fact's span into the body that produced it (`packages/db`'s `factsForEntity`, #17, a fact being a claim since LOR-1233). */
export interface FactSpan {
	start: number;
	end: number;
}

function computeLineStarts(source: string): number[] {
	const starts = [0];
	for (let i = 0; i < source.length; i++) {
		if (source[i] === '\n') starts.push(i + 1);
	}
	return starts;
}

/**
 * Renders `source` exactly like `renderMarkdown`, except the paragraph containing
 * `span` gets that exact character range wrapped in `<mark class="factspan highlight-selected">`, so the
 * Facts panel (B4 = B, "highlights the exact span of the body it came from") can point
 * at the sentence a fact was extracted from without the GM going and finding it by eye.
 *
 * Scoped to plain paragraphs on purpose: a heading or blockquote strips its own marker
 * before the inline token sees it, so the raw-source offset math below would silently be
 * wrong for those block types. A fact is, by construction, extracted from prose, never
 * from a heading, so this is a real constraint rather than a shortcut - if no paragraph
 * contains the span cleanly, the render falls back to plain markdown rather than guessing.
 */
export function renderMarkdownWithHighlight(
	source: string,
	universeSlug: string,
	targets: MentionTarget[],
	span: FactSpan,
	surface: MentionSurface,
	language?: string | null,
	locale?: Locale,
	plain?: PlainNames
): string {
	const env: MentionEnv = { universeSlug, targets, surface, language, locale, plain };
	const tokens = md.parse(source, env);
	const lineStarts = computeLineStarts(source);

	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.type !== 'paragraph_open' || !token.map) continue;
		const blockStart = lineStarts[token.map[0]];
		const blockEnd = lineStarts[token.map[1]] ?? source.length;
		if (span.start < blockStart || span.end > blockEnd) continue;

		const inline = tokens[i + 1];
		if (inline?.type !== 'inline') continue;
		const relStart = span.start - blockStart;
		const relEnd = span.end - blockStart;
		if (relStart < 0 || relEnd > inline.content.length || relStart >= relEnd) continue;

		const before = inline.content.slice(0, relStart);
		const mid = inline.content.slice(relStart, relEnd);
		const after = inline.content.slice(relEnd);

		const openTag = md.renderer.renderToken(tokens, i, md.options);
		const closeTag = md.renderer.renderToken(tokens, i + 2, md.options);
		const part = (text: string) =>
			renderMarkdownInline(text, universeSlug, targets, surface, language, locale, plain);
		const highlightedBlock =
			openTag +
			part(before) +
			`<mark class="factspan highlight-selected">${part(mid)}</mark>` +
			part(after) +
			closeTag;

		const beforeHtml = md.renderer.render(tokens.slice(0, i), md.options, env);
		const afterHtml = md.renderer.render(tokens.slice(i + 3), md.options, env);
		return beforeHtml + highlightedBlock + afterHtml;
	}

	return renderMarkdown(source, universeSlug, targets, surface, language, locale, plain);
}

/** The cover stands over the entry already: the text does not open on it again (LOR-2279).
 * Only the first picture of the text, and only when it is the cover. */
export function withoutCoverPicture(html: string, cover: string | null | undefined): string {
	if (!cover) return html;
	// The paragraph goes with it only when the picture is all it holds.
	return html.replace(/<p><img [^>]*><\/p>|<img [^>]*>/, (first) =>
		first.includes(`/media/${cover}"`) ? '' : first
	);
}

/**
 * Save-time normalisation (#105 acceptance): every `[[Name]]` that resolves, by canonical
 * name or by alias, is rewritten to `[[Canonical Name]]`. Run once here rather than trusted
 * from the client, since the editor's own resolution is a UX convenience, not the source of
 * truth for what got typed. An unresolved mention is left exactly as typed - normalising a
 * name nobody can match would silently invent a fact about what it refers to.
 */
export function normalizeMentions(
	body: string,
	targets: MentionTarget[],
	language?: string | null
): string {
	return body.replace(/\[\[([^\]\n]+)\]\]/g, (whole, rawName: string) => {
		const target = resolveMentionName(rawName, targets, language);
		if (!target) return whole;
		// Written without its article, as Italian writes it after a preposition: left as it is.
		const bare = withoutArticle(target.name);
		return bare !== target.name && mentionKey(bare) === mentionKey(rawName)
			? whole
			: `[[${target.name}]]`;
	});
}

/**
 * The opening of a body as plain prose, for the mention preview card (#364).
 *
 * `stripSecretsForPlayers` runs first, on both surfaces, always. `@canonry/lang` holds the
 * one definition of what a fence hides, and a preview that sliced a body itself would be a
 * second one living inside a floating box nobody thinks to audit, which is #355 all over
 * again. The GM's own card strips too, even though the GM may read the whole entry on the
 * page below: a glance card is exactly the surface that gets read over a shoulder at a
 * table, and one code path for both surfaces means the players' side cannot be the one that
 * quietly regresses.
 *
 * Then markdown becomes prose, because the card renders this as text and never as HTML: a
 * heading marker, an emphasis pair or an image reference would otherwise show up as
 * punctuation in the middle of a sentence. Truncation lands on a word boundary when there
 * is one close enough to the limit, and adds an ellipsis so a cut sentence reads as cut.
 */
export function mentionPreviewExcerpt(body: string, limit = 200): string {
	const plain = plainWords(body, { players: true });
	if (plain.length <= limit) return plain;
	const cut = plain.slice(0, limit);
	const lastSpace = cut.lastIndexOf(' ');
	const kept = lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : cut;
	return `${kept.trimEnd()}\u2026`;
}
