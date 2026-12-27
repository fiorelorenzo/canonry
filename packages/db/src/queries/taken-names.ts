/**
 * LOR-2078: an alias a model or an import proposes is left off when it is another entry's name,
 * so that no name answers to two entries. A name is compared without its article. An alias the
 * entry already has is the GM's and stays, and so does one the GM types on the entry, which does
 * not come through here.
 */
import { bareNameKey, type EntityAlias } from '@canonry/lang';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { bareKeyOf, textList } from './entry-names.js';

/** An alias that was left off, and the name of the entry it belonged to: what the card says. */
export interface LeftOffAlias {
	alias: string;
	name: string;
	/** As the card had tagged it, for when it is given back. */
	language?: string;
	/** The card's own page, read again since, no longer says it where the card may: it is not
	 * given back. */
	unstated?: boolean;
}

/** The `reject_reason` of an update that only gave its entry another entry's name. */
export const NAME_TAKEN = 'name_taken';

/** A patch's aliases exactly as it wrote them (strings, or `{ text, language }`), so a change to
 * them keeps the wire form that is already there. */
export function rawAliasesOf(patch: unknown): unknown[] {
	const aliases = (patch as { aliases?: unknown } | null)?.aliases;
	return Array.isArray(aliases) ? aliases : [];
}

/** The text of one alias in that wire form. */
export const textOfAlias = (alias: unknown): string =>
	typeof alias === 'string' ? alias : (alias as { text: string }).text;

/** What `evidence` has left off, with what `found` adds: one per alias. */
export function withLeftOff(evidence: unknown, found: readonly LeftOffAlias[]): LeftOffAlias[] {
	const byAlias = new Map(
		[
			...((evidence as { leftOffAliases?: LeftOffAlias[] } | null)?.leftOffAliases ?? []),
			...found
		].map((one) => [bareNameKey(one.alias), one])
	);
	return [...byAlias.values()];
}

/** `aliases` as an accept may write them onto the entry: without those that are, in the canon as
 * it is now, the name of another one. */
export async function withoutTakenAliases(
	db: Pick<Db, 'select'>,
	universeId: string,
	entry: {
		/** Null for an entry not created yet. */
		id: string | null;
		name: string;
		aliases: EntityAlias[];
		/** What it goes by already. */
		has?: readonly EntityAlias[];
	}
): Promise<{ aliases: EntityAlias[]; leftOff: LeftOffAlias[] }> {
	const kept = new Set([entry.name, ...(entry.has ?? []).map((a) => a.text)].map(bareNameKey));
	const asked = entry.aliases.map((a) => bareNameKey(a.text)).filter((key) => !kept.has(key));
	if (asked.length === 0) return { aliases: entry.aliases, leftOff: [] };
	const rows = await db
		.select({ name: entity.name })
		.from(entity)
		.where(
			and(
				eq(entity.universeId, universeId),
				sql`${bareKeyOf(entity.name)} = any(${textList(asked)})`,
				entry.id ? ne(entity.id, entry.id) : undefined
			)
		)
		.orderBy(entity.name);
	const taken = new Map(rows.map((row) => [bareNameKey(row.name), row.name]));
	const leftOff: LeftOffAlias[] = [];
	const aliases = entry.aliases.filter((alias) => {
		const key = bareNameKey(alias.text);
		const name = kept.has(key) ? undefined : taken.get(key);
		if (name !== undefined) leftOff.push({ alias: alias.text, name });
		return name === undefined;
	});
	return { aliases, leftOff };
}
