/**
 * The server half of `#lib/kinds.ts`: loading a universe's entity kinds as the catalogue a
 * loader or an action asks "is this key one this universe has" and "which shipped kind does
 * it render as" of. One read per call, which a loader that needs both an answer and the
 * layout's own copy (`parent()`) can skip by rebuilding from `data.kinds` instead.
 */
import { entityKindIndexForUniverse, listEntityKindsForUniverse, type Db } from '@canonry/db';
import {
	isShippedEntityKind,
	type EntityKindKey,
	type ShippedEntityKind
} from '@canonry/db/schema';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { KindCatalogue, toKindViews } from '#lib/kinds.ts';

export async function kindCatalogueFor(
	db: Db,
	universeId: string,
	locale: string
): Promise<KindCatalogue> {
	return new KindCatalogue(toKindViews(await listEntityKindsForUniverse(db, universeId)), locale);
}

/** The shipped kind `key` renders as in `universeId`, read straight from the hierarchy for a
 * server route that holds one key and has no use for the whole catalogue. An unknown key is
 * an item, the neutral reading `KindCatalogue.root` gives it too. */
export async function rootKindOf(
	db: Db,
	universeId: string,
	key: EntityKindKey
): Promise<ShippedEntityKind> {
	if (isShippedEntityKind(key)) return key;
	return (await entityKindIndexForUniverse(db, universeId)).rootKey(key) ?? 'item';
}

/** What a surface with no catalogue in its page (the mention card, the players' wiki) needs
 * to draw one entry's kind: the word for it in `locale`, and the shipped kind it renders
 * as. The word for a shipped kind is the bundle's lowercase one the entry page's badge has
 * always used. */
export async function kindDisplay(
	db: Db,
	universeId: string,
	key: EntityKindKey,
	locale: Locale
): Promise<{ typeLabel: string; coverKind: ShippedEntityKind }> {
	const catalogue = await kindCatalogueFor(db, universeId, locale);
	return {
		typeLabel: catalogue.label(key, messages(locale).proposals.diffCard.entityTypeLabel),
		coverKind: catalogue.root(key)
	};
}
