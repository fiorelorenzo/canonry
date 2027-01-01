/**
 * LOR-2093: the passages of a document that no card carries, kept on the job's checkpoint for the
 * GM. They are the file's own words and include what it hides from players, so only the GM's
 * screens read them.
 */
import { entityUpdateTargetsByIds, proposalPatches, type Db } from '@canonry/db';
import { carriedBy, leftPassages, saidByNoCard, type Passage } from './coverage.js';
import { fileNames, isWhollyHidden, splitHidden } from './hidden.js';

/** How many passages of one document are listed, and how long one may be. */
export const LISTED_PASSAGES = 12;
const LISTED_CHARS = 300;

export interface LeftPassage {
	text: string;
	/** In a passage players do not see. */
	gm?: true;
}

/** What a checkpoint keeps of one document's left passages. */
export interface LeftDocument {
	title: string;
	path: string;
	passages: LeftPassage[];
	/** Passages past the ones listed. */
	more: number;
	/** What the GM saved the page as, from the import's own page. */
	saved?: LeftSaved;
}

export interface LeftSaved {
	as: 'rules' | 'entry';
	/** The rules page or the entry. */
	id: string;
	/** The entry's address. */
	slug?: string;
	/** This made it, so taking it back deletes it; a page the world had already stays. */
	made: boolean;
}

/** A document whose passages are being checked: its passages, the names it goes by, and where
 * it hides from players. */
export interface CheckedDocument {
	title: string;
	path: string;
	/** Null for a page that is not checked (`passagesOf`). */
	passages: Passage[] | null;
	names: string[];
	hidden: { start: number; end: number }[] | 'all';
}

export function checkedDocument(
	path: string,
	source: string,
	passages: Passage[] | null,
	title: string | undefined,
	gmOnly: boolean
): CheckedDocument {
	return {
		title:
			title ??
			path
				.split('/')
				.pop()!
				.replace(/\.[A-Za-z][A-Za-z0-9]{0,7}$/, ''),
		path,
		passages,
		names: fileNames(path, source, title),
		hidden: gmOnly || isWhollyHidden(source) ? 'all' : splitHidden(path, source).hidden
	};
}

/** The words of a card's patch: what an entry, an update or an addition says. */
export function patchText(patch: unknown): string {
	if (typeof patch !== 'object' || patch === null) return '';
	const said: string[] = [];
	for (const [key, value] of Object.entries(patch)) {
		if (['name', 'body', 'after'].includes(key) && typeof value === 'string') said.push(value);
		if (key === 'aliases' && Array.isArray(value)) {
			for (const alias of value) {
				if (typeof alias === 'string') said.push(alias);
				else if (alias && typeof alias === 'object' && 'text' in alias) {
					said.push(String(alias.text));
				}
			}
		}
	}
	return said.join('\n');
}

/** What became of one document's sightings, for the passages they carry. */
export interface DocumentCards {
	/** The words of the cards being written and of the ties proposed. */
	texts: string[];
	quotes: { start: number; end: number }[];
	/** Entries a sighting resolved onto, and cards it joined. */
	entityIds: string[];
	proposalIds: string[];
}

/** The passages of a document that neither a card of it nor an entry it matched says. */
export async function leftOfDocument(
	db: Db,
	checked: CheckedDocument,
	cards: DocumentCards
): Promise<Passage[]> {
	if (!checked.passages?.length) return [];
	const [entries, patches] = await Promise.all([
		entityUpdateTargetsByIds(db, cards.entityIds),
		proposalPatches(db, { ids: cards.proposalIds })
	]);
	const carried = carriedBy(
		[
			...checked.names,
			...cards.texts,
			...[...entries.values()].map((entry) =>
				[entry.name, ...entry.aliases, entry.body].join('\n')
			),
			...patches.map(patchText)
		],
		cards.quotes
	);
	return leftPassages(checked.passages, carried);
}

/** A document's left passages as its checkpoint keeps them, or nothing where none are left. */
export function leftDocument(checked: CheckedDocument, left: readonly Passage[]) {
	if (left.length === 0) return undefined;
	// Any of it: a comment inside a line hides words of a sentence that starts in the open.
	const hidden = (passage: Passage) =>
		checked.hidden === 'all' ||
		checked.hidden.some((range) => passage.start < range.end && passage.end > range.start);
	const kept: LeftDocument = {
		title: checked.title,
		path: checked.path,
		passages: left.slice(0, LISTED_PASSAGES).map((passage) => ({
			text:
				passage.text.length > LISTED_CHARS
					? `${passage.text.slice(0, LISTED_CHARS).trimEnd()}…`
					: passage.text,
			...(hidden(passage) ? { gm: true as const } : {})
		})),
		more: Math.max(0, left.length - LISTED_PASSAGES)
	};
	return kept;
}

/** Once every document is written: takes off each one's list what a card of another document of
 * this job says by itself. */
export async function leftAcrossJob(
	db: Db,
	importJobId: string,
	documents: readonly { checked: CheckedDocument; left: Passage[] }[]
): Promise<Passage[][]> {
	if (documents.every((document) => document.left.length === 0)) {
		return documents.map((document) => document.left);
	}
	const cards = (await proposalPatches(db, { importJobId })).map(patchText);
	// All the job's passages at once, so that the cards are indexed once.
	const unsaid = new Set(
		saidByNoCard(
			documents.flatMap((document) => document.left),
			cards
		)
	);
	return documents.map(({ left }) => left.filter((passage) => unsaid.has(passage)));
}
