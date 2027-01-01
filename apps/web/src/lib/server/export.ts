/**
 * Issue #21, decision F4 = A: a flat zip, one markdown file per entity plus a README,
 * built without ever holding the whole universe in memory. `streamEntitiesForExport`
 * (packages/db) hands entities over one at a time from a Postgres cursor; this file
 * turns each one into a zip entry and pushes the zip's own compressed bytes straight
 * onto the HTTP response as fflate produces them, so neither the database rows nor the
 * finished archive sit fully buffered anywhere in this process.
 *
 * Every scalar in the frontmatter is written with JSON.stringify, which is also valid
 * YAML flow-scalar syntax (YAML is a superset of JSON here): any standard YAML reader,
 * Obsidian's frontmatter parser included, reads it correctly, and `parseExportedFrontmatter`
 * below can read it back with nothing more than JSON.parse per line - no YAML dependency
 * needed for a format this file both writes and owns the reading of.
 */
import { Zip, ZipDeflate } from 'fflate';
import type { Locale } from '#lib/i18n/index.ts';
import {
	countEntitiesForExport,
	linksForExport,
	listRulesPages,
	slugifyEntityName,
	type RulesPageRow,
	streamEntitiesForExport,
	type Db,
	type ExportEntityRow,
	type ExportLinkRow,
	type UniverseExportMeta
} from '@canonry/db';

const encoder = new TextEncoder();

export function exportZipFilename(universeSlug: string): string {
	return `${universeSlug}-export.zip`;
}

/** One `key: value` frontmatter line. JSON.stringify always produces a double-quoted
 * YAML flow scalar (or a `[...]` flow sequence for `aliases`), so this never needs to
 * decide whether a name, alias or slug happens to need quoting. */
function frontmatterLine(key: string, value: string | string[] | Record<string, string>): string {
	return `${key}: ${JSON.stringify(value)}`;
}

/** Each tagged alias's language by its text (LOR-1232, B53), the line a re-import reads the
 * tags back from. The plain `aliases` list stays what every Obsidian-style reader expects; this
 * sits beside it, and an alias nobody has tagged is simply not in it. */
function aliasLanguages(aliases: ExportEntityRow['aliases']): Record<string, string> {
	const tagged: Record<string, string> = {};
	for (const alias of aliases) if (alias.language !== null) tagged[alias.text] = alias.language;
	return tagged;
}

/** The fields that survive a round trip, per issue #21: name, type, aliases, slug,
 * visibility, timestamps. Everything after the closing `---` is `entity.body` untouched -
 * no re-wrapping, no re-encoding `[[Name]]` mentions - because markdown is the stored
 * form (decision B2) and this is the direction export has to be lossless in: what gets
 * written here has to be exactly what is canon right now. */
export function renderEntryMarkdown(entry: ExportEntityRow): string {
	const frontmatter = [
		'---',
		frontmatterLine('name', entry.name),
		frontmatterLine('type', entry.type),
		frontmatterLine(
			'aliases',
			entry.aliases.map((alias) => alias.text)
		),
		frontmatterLine('alias_languages', aliasLanguages(entry.aliases)),
		frontmatterLine('slug', entry.slug),
		frontmatterLine('visibility', entry.visibility),
		frontmatterLine('created_at', entry.createdAt.toISOString()),
		frontmatterLine('updated_at', entry.updatedAt.toISOString()),
		'---'
	].join('\n');
	return `${frontmatter}\n\n${entry.body}`;
}

/** LOR-2090: where a rules page sits in the archive. Its own folder, and the start of its id in
 * the name, so two pages of one title are two files. */
export function rulesPageFilename(page: Pick<RulesPageRow, 'id' | 'title'>): string {
	return `rules/${slugifyEntityName(page.title)}-${page.id.slice(0, 8)}.md`;
}

/** A rules page as written, under frontmatter that says what it is. */
export function renderRulesPageMarkdown(page: RulesPageRow): string {
	const frontmatter = [
		'---',
		frontmatterLine('canonry', 'rules_page'),
		frontmatterLine('name', page.title),
		frontmatterLine('created_at', page.createdAt.toISOString()),
		frontmatterLine('updated_at', page.updatedAt.toISOString()),
		'---'
	].join('\n');
	return `${frontmatter}\n\n${page.body}`;
}

/** The links and facts, one line each, entries named as their text names them (LOR-2267). */
export function renderLinksMarkdown(links: ExportLinkRow[]): string {
	const lines = links.map((link) => {
		const said =
			link.object !== null
				? `[[${link.object}]]`
				: JSON.stringify((link.value as { value?: unknown } | null)?.value ?? '');
		const span =
			link.validFrom === null && link.validTo === null
				? ''
				: ` (sessions ${link.validFrom ?? 'start'} to ${link.validTo ?? 'now'})`;
		// One mark, the strongest reason the players do not have it.
		const mark = link.kept
			? ' (only for you)'
			: link.gmEntry
				? ' (GM-only entry)'
				: link.revealed
					? ''
					: ' (not shown to players)';
		return `- [[${link.subject}]] ${link.predicate} ${said}${span}${mark}`;
	});
	return `# Links and facts\n\n${lines.join('\n')}\n`;
}

export function renderReadme(
	universe: UniverseExportMeta,
	entryCount: number,
	generatedAt: Date,
	rulesPageCount = 0,
	linkCount = 0,
	locale: Locale = 'en'
): string {
	const dateLabel = generatedAt.toISOString().slice(0, 10);
	if (locale === 'it') {
		return `# ${universe.name}

Esportato da Canonry il ${dateLabel}.

Questo zip contiene un file di testo (Markdown) per ogni voce del mondo: ${entryCount}
${entryCount === 1 ? 'file' : 'file in tutto'}, uno per voce, con il nome breve della voce e l'estensione .md.
${
	rulesPageCount > 0
		? `
La cartella rules contiene le pagine di regole (listini, regole di casa, tabelle), ${rulesPageCount} in tutto,
così come sono scritte, sotto un blocco che dice canonry: "rules_page". Sono del GM e i giocatori non le vedono.
`
		: ''
}${
			linkCount > 0
				? `
links.md elenca i legami tra le voci e i fatti su di esse, ${linkCount} in tutto. Una riga che i
giocatori non hanno dice perché: (only for you) solo per te, (GM-only entry) voce solo del GM,
(not shown to players) non mostrata ai giocatori.
`
				: ''
		}
Non ci sono: immagini e suoni, cosa hanno visto i giocatori, le versioni precedenti delle voci e
quello che aspetta una tua decisione.

Ogni file inizia con un blocco YAML (name, type, aliases, alias_languages, slug, visibility,
created_at, updated_at), poi il testo della voce esattamente come Canonry lo conserva, menzioni
[[Nome]] comprese. È la copia del GM, non la wiki dei giocatori: una voce con visibility:
"gm_only" è inclusa, e lo dice.
`;
	}
	const fileWord = entryCount === 1 ? 'file' : 'files';
	return `# ${universe.name}

Exported from Canonry on ${dateLabel}.

This zip holds a markdown export of every entry in this world: ${entryCount} ${fileWord},
one per entry, at the top level, each named after the entry's slug with a .md extension.
${
	rulesPageCount > 0
		? `
The rules folder holds the rules pages (price lists, house rules, tables), ${rulesPageCount} in all,
each as written, under a frontmatter block that says canonry: "rules_page". They are the GM's own
and are not part of what the players see.
`
		: ''
}${
		linkCount > 0
			? `
links.md lists the links between entries and the facts about them, ${linkCount} in all. A line the
players do not have says why: (only for you), (GM-only entry) or (not shown to players).
`
			: ''
	}
Not in this zip: images and sounds, what the players have been shown, earlier versions of the
entries, and what is still waiting to be decided.

Each file opens with a YAML frontmatter block (name, type, aliases, alias_languages, slug,
visibility, created_at, updated_at), then the entry's body exactly as Canonry stores it, mentions
written as [[Name]] and all. This is the GM's own copy, not the players' wiki: an entry
whose frontmatter says visibility: "gm_only" is included here with that visibility named,
not hidden and not filtered out.

Every [[Name]] mention is left exactly as written rather than rewritten into a relative
link, so the files read correctly the moment this zip is unpacked into an Obsidian vault,
or read as plain text anywhere else.
`;
}

/** Parses exactly what `renderEntryMarkdown` writes: the frontmatter block between the
 * opening `---` and the first `\n---\n\n` after it, one JSON-valued field per line, then
 * everything after that boundary as the body, untouched. Exists so the export's own
 * round-trip test can prove the frontmatter parses and the body it recovers is
 * byte-identical to what went in, without pulling in a general YAML parser to check a
 * format this module fully controls both ends of. */
export interface ParsedExportFile {
	frontmatter: {
		name: string;
		type: string;
		aliases: string[];
		/** The language of each tagged alias, by its text; an untagged alias is not in it. */
		alias_languages: Record<string, string>;
		slug: string;
		visibility: string;
		created_at: string;
		updated_at: string;
	};
	body: string;
}

export function parseExportedFrontmatter(fileContent: string): ParsedExportFile {
	const OPEN = '---\n';
	const CLOSE = '\n---\n\n';
	if (!fileContent.startsWith(OPEN)) {
		throw new Error('export file does not open with a frontmatter block');
	}
	const closeIndex = fileContent.indexOf(CLOSE);
	if (closeIndex === -1) {
		throw new Error('export file frontmatter block is never closed');
	}

	const fields: Record<string, unknown> = {};
	const block = fileContent.slice(OPEN.length, closeIndex);
	for (const line of block.split('\n')) {
		const separator = line.indexOf(': ');
		if (separator === -1) {
			throw new Error(`malformed frontmatter line: ${line}`);
		}
		fields[line.slice(0, separator)] = JSON.parse(line.slice(separator + 2));
	}

	return {
		frontmatter: fields as ParsedExportFile['frontmatter'],
		body: fileContent.slice(closeIndex + CLOSE.length)
	};
}

/** Issue #21 acceptance: streams the whole zip, README included, without ever holding
 * more than one entity's markdown and one batch of database rows in memory. The README
 * needs an accurate entry count, which `countEntitiesForExport` answers with one cheap
 * scalar query up front; the entity bodies themselves still only ever arrive through the
 * cursor in `streamEntitiesForExport`, one batch at a time. */
export function streamUniverseExportZip(
	db: Db,
	universe: UniverseExportMeta,
	generatedAt: Date = new Date(),
	locale: Locale = 'en'
): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		async start(controller) {
			const zip = new Zip((err, chunk, final) => {
				if (err) {
					controller.error(err);
					return;
				}
				if (chunk) controller.enqueue(chunk);
				if (final) controller.close();
			});

			try {
				const entryCount = await countEntitiesForExport(db, universe.id);
				const rulesPages = await listRulesPages(db, universe.id);
				const links = await linksForExport(db, universe.id);

				const readme = new ZipDeflate('README.md');
				zip.add(readme);
				readme.push(
					encoder.encode(
						renderReadme(universe, entryCount, generatedAt, rulesPages.length, links.length, locale)
					),
					true
				);

				for await (const entity of streamEntitiesForExport(db, universe.id)) {
					const file = new ZipDeflate(`${entity.slug}.md`);
					zip.add(file);
					file.push(encoder.encode(renderEntryMarkdown(entity)), true);
				}

				for (const page of rulesPages) {
					const file = new ZipDeflate(rulesPageFilename(page));
					zip.add(file);
					file.push(encoder.encode(renderRulesPageMarkdown(page)), true);
				}

				if (links.length > 0) {
					const file = new ZipDeflate('links.md');
					zip.add(file);
					file.push(encoder.encode(renderLinksMarkdown(links)), true);
				}

				zip.end();
			} catch (err) {
				controller.error(err);
			}
		}
	});
}
