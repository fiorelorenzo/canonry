// LOR-2289, SPEC.md §10: one secret sentence given to the players, on the GM's press alone. It
// leaves the hidden part of the GM's text and is revealed in one transaction, and taking it back
// restores both.
import { hideGiven, openSecret, revealParts, secretSentences, sentenceKey } from '@canonry/lang';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { givenSecret } from '../schema/players.js';
import { revision } from '../schema/revision.js';
import { saveEntityBody } from './entities.js';
import { revealChosen, secretNames } from './reveal-choice.js';
import {
	hideFromPlayers,
	holdText,
	refuseKept,
	restorePlayers,
	undoable,
	type PlayersSnapshot,
	type PlayersThing
} from './revealed.js';

/** What a reveal replaced: the players' pages, and the entry's text when a secret left it. */
export interface RevealSnapshot extends PlayersSnapshot {
	text?: { entityId: string; userId: string; before: string; after: string; keys: string[] };
}

class Refused extends Error {
	constructor(readonly outcome: 'changed' | 'closed') {
		super(outcome);
	}
}

const locked = async (db: Pick<Db, 'select'>, entityId: string) => {
	const [row] = await db
		.select({
			name: entity.name,
			aliases: entity.aliases,
			body: entity.body,
			language: entity.language,
			languageSource: entity.languageSource
		})
		.from(entity)
		.where(eq(entity.id, entityId))
		.for('update');
	return row!;
};

async function write(
	tx: Db,
	input: { universeId: string; entityId: string; userId: string; body: string }
) {
	const row = await locked(tx, input.entityId);
	const [parent] = await tx
		.select({ id: revision.id })
		.from(revision)
		.where(eq(revision.entityId, input.entityId))
		.orderBy(desc(revision.createdAt))
		.limit(1);
	await saveEntityBody(tx, {
		universeId: input.universeId,
		entityId: input.entityId,
		entityName: row.name,
		entityAliases: row.aliases,
		...(parent && { parentRevisionId: parent.id }),
		authorUserId: input.userId,
		body: input.body,
		current: { language: row.language, languageSource: row.languageSource }
	});
}

const openParts = (body: string) =>
	revealParts(body).flatMap((part) =>
		part.kind === 'sentence' && part.fence === null ? [part] : []
	);

/** The sentences `next` says in the open that `body` did not. */
function added(body: string, next: string) {
	const had = openParts(body).map((part) => sentenceKey(part.key));
	return openParts(next).filter((part) => {
		const at = had.indexOf(sentenceKey(part.key));
		if (at === -1) return true;
		had.splice(at, 1);
		return false;
	});
}

/** Whether the sentence `asked` names can be given alone, as the entry reads now. */
export async function secretOpens(db: Db, entityId: string, asked: string): Promise<boolean> {
	const [row] = await db.select({ body: entity.body }).from(entity).where(eq(entity.id, entityId));
	if (!row) return false;
	const name = secretNames(row.body);
	const named = secretSentences(row.body).find((one) => name(one.from) === asked);
	return !!named && openSecret(row.body, named.from) !== null;
}

/** Gives the players the secret sentence `asked` names, as the GM was shown it. `'changed'`, with
 * nothing written, when the entry no longer reads as it did then, and `'closed'` when the sentence
 * cannot leave its secret alone. */
export async function revealSecret(
	db: Db,
	input: {
		universeId: string;
		entityId: string;
		sessionEntityId: string | null;
		asked: string;
		confirmedBy: string;
	}
): Promise<{ outcome: 'changed' | 'closed' } | { outcome: 'revealed'; snapshot: RevealSnapshot }> {
	const { universeId, entityId, confirmedBy: userId } = input;
	try {
		let text: NonNullable<RevealSnapshot['text']>;
		const { snapshot } = await undoable(db, input, async (tx) => {
			await refuseKept(tx, [entityId]);
			const { body } = await locked(tx, entityId);
			const asked = secretNames(body);
			const named = secretSentences(body).find((one) => asked(one.from) === input.asked);
			if (!named) throw new Refused('changed');
			const secret = openSecret(body, named.from);
			if (!secret) throw new Refused('closed');
			const parts = added(body, secret.body);
			await write(tx, { universeId, entityId, userId, body: secret.body });
			const outcome = await revealChosen(tx, {
				universeId,
				entityId,
				sessionEntityId: input.sessionEntityId,
				sentences: parts.map((part) => part.key),
				headings: [],
				claimIds: [],
				confirmedBy: userId
			});
			if (outcome === 'changed') throw new Refused('changed');
			const given = await tx
				.insert(givenSecret)
				.values(parts.map(({ key }) => ({ entityId, key, text: secret.text, nth: secret.nth })))
				.onConflictDoNothing()
				.returning({ key: givenSecret.key });
			text = {
				entityId,
				userId,
				before: body,
				after: secret.body,
				keys: given.map((row) => row.key)
			};
		});
		return { outcome: 'revealed', snapshot: { ...snapshot, text: text! } };
	} catch (error) {
		if (error instanceof Refused) return { outcome: error.outcome };
		throw error;
	}
}

/** Undoes a reveal. False, and nothing written, when what players have, or the text a secret
 * left, was changed since. */
export async function restoreReveal(db: Db, snapshot: RevealSnapshot): Promise<boolean> {
	const { universeId, text } = snapshot;
	if (!text) return restorePlayers(db, snapshot);
	return db.transaction(async (transaction) => {
		const tx = transaction as unknown as Db;
		const { body } = await locked(tx, text.entityId);
		if (body !== text.after || !(await restorePlayers(tx, snapshot))) return false;
		await write(tx, { universeId, ...text, body: text.before });
		await forget(tx, text.entityId, text.keys);
		return true;
	});
}

const forget = async (db: Pick<Db, 'delete'>, entityId: string, keys: string[]) => {
	if (keys.length === 0) return;
	await db
		.delete(givenSecret)
		.where(and(eq(givenSecret.entityId, entityId), inArray(givenSecret.key, keys)));
};

/** Takes one thing back from players. A sentence that was a secret until it was given, alone or
 * with its whole page, goes under a secret block again, so no later reveal gives it unasked. */
export async function takeBack(
	db: Db,
	input: { universeId: string; entityId: string; thing: PlayersThing; userId: string }
): Promise<boolean> {
	const { universeId, entityId, thing, userId } = input;
	return db.transaction(async (transaction) => {
		const tx = transaction as unknown as Db;
		await holdText(tx, [entityId]);
		const hidden = await hideFromPlayers(tx, { universeId, entityId, thing });
		if (thing.kind !== 'sentence' && thing.kind !== 'page') return hidden;
		const given = await tx.select().from(givenSecret).where(eq(givenSecret.entityId, entityId));
		// A sentence of several keys is taken back whole, the later of two alike first, so the
		// earlier keeps its place.
		const named = given
			.filter((row) => thing.kind === 'page' || row.key === thing.key)
			.sort((a, b) => b.nth - a.nth);
		if (named.length === 0) return hidden;
		const { body } = await locked(tx, entityId);
		let next = body;
		const done = new Set<string>();
		for (const { text, nth } of named) {
			const sentence = `${nth}\0${text}`;
			if (done.has(sentence)) continue;
			done.add(sentence);
			const under = hideGiven(next, text, nth);
			const rows = given.filter((row) => row.text === text && row.nth === nth);
			const keys = rows.map((row) => row.key);
			if (under !== null) {
				next = under;
				await forget(tx, entityId, keys);
			} else {
				await tx
					.update(givenSecret)
					.set({ taken: true })
					.where(and(eq(givenSecret.entityId, entityId), inArray(givenSecret.key, keys)));
			}
		}
		if (next !== body) await write(tx, { universeId, entityId, userId, body: next });
		return hidden;
	});
}
