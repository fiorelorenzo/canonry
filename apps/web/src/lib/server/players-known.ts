/**
 * What the players' wiki lists and searches (LOR-2273): `playersKnowledge`, which reads copies and
 * nothing live, with the text made plain and the covers held to the picture gate.
 */
import { mentionPreviewExcerpt } from '#lib/markdown.ts';
import {
	playersKnowledge,
	publicMediaAssetIds,
	type Db,
	type KnownEntryRow,
	type KnownLinkRow
} from '@canonry/db';
import type { ShippedEntityKind } from '@canonry/db/schema';
import type { Locale } from '@canonry/lang';
import { messages } from '#lib/i18n/index.ts';
import { plainWords } from '@canonry/lang';
import { capitalised, loadPlayerDiary } from '#lib/server/players.ts';
import { SECTIONS, type Section } from '#lib/players/sections.ts';

export interface KnownItem {
	slug: string;
	name: string;
	status: 'full' | 'gap';
	kind: ShippedEntityKind;
	kindLabel: string;
	/** When it was last revealed, in milliseconds: what the "new" mark is held against. */
	at: number;
	/** One line of what they know, empty for a name they have only heard. */
	line: string;
	coverId: string | null;
}

export interface SearchItem extends Omit<KnownItem, 'kind'> {
	kind: ShippedEntityKind;
	/** Everything they may read about it, plain. */
	text: string;
}

const LINE_LENGTH = 110;

function itemOf(entry: KnownEntryRow, covers: Set<string>, locale: Locale): KnownItem {
	const facts = entry.facts.map((text) => plainWords(text));
	return {
		slug: entry.slug,
		name: entry.name,
		status: entry.status,
		kind: entry.kind,
		kindLabel: capitalised(
			entry.kindLabel || messages(locale).proposals.diffCard.entityTypeLabel(entry.kind),
			locale
		),
		at: entry.at.getTime(),
		line: mentionPreviewExcerpt(entry.body, LINE_LENGTH) || (facts[0] ?? ''),
		coverId: entry.coverImageId && covers.has(entry.coverImageId) ? entry.coverImageId : null
	};
}

async function known(
	db: Db,
	universeId: string,
	locale: Locale
): Promise<{ entries: KnownEntryRow[]; links: KnownLinkRow[]; covers: Set<string> }> {
	const { entries, links } = await playersKnowledge(db, universeId, locale);
	const ids = entries.flatMap((entry) => entry.coverImageId ?? []);
	const covers =
		ids.length > 0 ? await publicMediaAssetIds(db, universeId, ids) : new Set<string>();
	entries.sort((a, b) => a.name.localeCompare(b.name, locale));
	return { entries, links, covers };
}

export interface MapEntry {
	slug: string;
	name: string;
	kind: ShippedEntityKind;
}

export interface MapLink {
	a: number;
	b: number;
	key: string;
	label: string;
	read: boolean;
}

/** The map of what they know: the places and whatever a known link ties to one of them, with every
 * link among those. Null when there is nothing to draw a line between. */
function mapOf(
	entries: readonly KnownEntryRow[],
	links: readonly KnownLinkRow[]
): { entries: MapEntry[]; links: MapLink[] } | null {
	const byId = new Map(entries.map((entry) => [entry.id, entry]));
	const shown = new Set<string>();
	for (const link of links) {
		if (byId.get(link.from)?.kind === 'place' || byId.get(link.to)?.kind === 'place') {
			shown.add(link.from).add(link.to);
		}
	}
	if (shown.size < 3) return null;
	const nodes = entries.filter((entry) => shown.has(entry.id));
	const index = new Map(nodes.map((entry, at) => [entry.id, at]));
	return {
		entries: nodes.map(({ slug, name, kind }) => ({ slug, name, kind })),
		links: links.flatMap(({ from, to, key, label, read }) => {
			const a = index.get(from);
			const b = index.get(to);
			return a === undefined || b === undefined ? [] : [{ a, b, key, label, read }];
		})
	};
}

/** One of the wiki's lists, grouped by kind, with the map over the places. */
export async function loadPlayersList(
	db: Db,
	universeId: string,
	section: Section,
	locale: Locale
) {
	const { entries, links, covers } = await known(db, universeId, locale);
	return {
		section,
		groups: SECTIONS[section].flatMap((kind) => {
			const items = entries
				.filter((entry) => entry.kind === kind)
				.map((entry) => itemOf(entry, covers, locale));
			return items.length > 0 ? [{ kind, items }] : [];
		}),
		map: section === 'places' ? mapOf(entries, links) : null
	};
}

/** What the search looks through: the entries they know and the sessions of their diary. */
export async function loadPlayersSearch(
	db: Db,
	universeId: string,
	universeSlug: string,
	locale: Locale
): Promise<{ items: SearchItem[]; sessions: { slug: string; name: string; text: string }[] }> {
	const [{ entries, covers }, diary] = await Promise.all([
		known(db, universeId, locale),
		loadPlayerDiary(db, universeId, universeSlug, locale)
	]);
	return {
		items: entries.map((entry) => ({
			...itemOf(entry, covers, locale),
			text: [
				mentionPreviewExcerpt(entry.body, Infinity),
				...entry.facts.map((text) => plainWords(text))
			]
				.filter(Boolean)
				.join(' ')
		})),
		sessions: diary.sessions.map((session) => ({
			slug: session.slug,
			name: session.name,
			text: mentionPreviewExcerpt(session.body, Infinity)
		}))
	};
}
