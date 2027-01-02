import { withoutArticle, type EntityAlias } from './aliases.js';

/**
 * `[[Name]]` mention syntax (#105): the display-time counterpart to this package's fence
 * definition (`secret-blocks.ts`). Strips a `[[Name]]` mention down to its bare name for a
 * context that quotes stored body text as prose rather than rendering it as markdown - a
 * source chip, a Facts panel excerpt, an Ask answer composed by reading canon directly
 * rather than a model - which is meant to read like the sentence it quotes, brackets never
 * being markdown syntax the GM wrote to be read aloud. The stored span itself is untouched;
 * this only shapes what a caller shows next to it.
 *
 * Lived in `apps/web/src/lib/markdown.ts` until #545: `packages/copilot`'s Ask needed the
 * identical strip for its AI-off answer (`runAsk`'s reading-only branch reads canon
 * directly, with no model and therefore no component standing between the stored sentence
 * and the reader), and that package cannot import from `apps/web` any more than
 * `@canonry/db` could import `stripSecretsForPlayers` from there before #306 moved it into
 * this package for the same reason. `apps/web/src/lib/markdown.ts` re-exports this rather
 * than moving its many existing callers.
 */
export function stripMentionSyntax(text: string): string {
	return (
		text
			// A source file may write `[[Target|label]]`: the label is what its reader saw.
			.replace(/\[\[([^[\]\n]+)\]\]/g, (_, inner: string) => inner.slice(inner.indexOf('|') + 1))
			// A quote cut short can end inside a link.
			.replace(/\[\[(?:[^[\]\n|]*\|)?/g, '')
	);
}

/** `[start, end)` of `text`, widened so that neither end falls inside a `[[link]]`: a passage
 * quoted from a file is still a passage of it, with each link whole. */
export function wholeMentions(
	text: string,
	start: number,
	end: number
): { start: number; end: number } {
	/** The link `at` cuts in two, looked for on its own line. */
	const around = (at: number) => {
		const open = text.lastIndexOf('[[', at - 1);
		if (open < 0 || at <= 0) return null;
		const close = text.indexOf(']]', open + 2);
		if (close < 0 || at >= close + 2 || text.slice(open, close).includes('\n')) return null;
		return { start: open, end: close + 2 };
	};
	return { start: around(start)?.start ?? start, end: around(end)?.end ?? end };
}

/** Every name a text mentions with `[[Name]]`, trimmed, each once. */
export function mentionNames(text: string): string[] {
	const names = new Set<string>();
	// A `[[` that does not close as one is taken with what ends it, so that a long run of brackets
	// is read once and not again from each of them.
	for (const [, inner, end] of text.matchAll(/\[\[([^\]\n]*)(\]\]|[\]\n]|$)/g)) {
		const name = end === ']]' ? inner!.trim() : '';
		if (name) names.add(name);
	}
	return [...names];
}

/** The slice of an entity a mention needs to resolve and link to it. Deliberately not the
 * full entity row: this travels into `env` on every render call. */
export interface MentionTarget {
	name: string;
	slug: string;
	/** Every other name the entry goes by, each with the language it is in (LOR-1232). A
	 * mention resolves by any of them, whichever language the text that names it is in. */
	aliases: EntityAlias[];
}

/** A name as mentions compare it: case, composed accents and the typographic apostrophe do not
 * tell two names apart. */
export function mentionKey(name: string): string {
	return name.trim().normalize('NFC').replaceAll('’', "'").toLowerCase();
}

/** Case-insensitive match against an entity's canonical name or any of its aliases, in
 * whichever language the alias is. Exported so the renderer, the editor's mention menu (#105), a reveal (LOR-1583) and the
 * save-time normaliser resolve exactly the same way; independent
 * implementations of "does this name mean this entity" is how they'd quietly disagree.
 *
 * LOR-1232 (B51): a canonical name beats an alias of another entry. When two entries both
 * go by the text as an alias, the one whose alias is in `language` (the language of the
 * entry the mention is written in) wins, and otherwise the first listed does, as before. */
export function resolveMentionName<T extends MentionTarget>(
	name: string,
	targets: T[],
	language?: string | null
): T | undefined {
	const key = mentionKey(name);
	if (!key) return undefined;
	const byName = targets.find((target) => mentionKey(target.name) === key);
	if (byName) return byName;
	let fallback: T | undefined;
	for (const target of targets) {
		for (const alias of target.aliases) {
			if (mentionKey(alias.text) !== key) continue;
			if (language && alias.language === language) return target;
			fallback ??= target;
		}
	}
	if (fallback) return fallback;
	// A name without its article ("del [[Faro di Capo Sale]]") names the one entry that has it.
	const bare = targets.filter((target) => mentionKey(withoutArticle(target.name)) === key);
	return bare.length === 1 ? bare[0] : undefined;
}
