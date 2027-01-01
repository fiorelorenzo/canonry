/** Fixture builders for this package's integration tests. Not a *.test.ts file, so vitest never
 * runs it as a suite. Everything goes through the real tables; nothing is mocked. */
import { randomUUID } from 'node:crypto';
import {
	and,
	ClaimSentenceHiddenError,
	createEntityKind,
	EntryHiddenError,
	eq,
	isNull,
	revealClaimLive,
	revealChosen,
	revealOffer,
	type Db
} from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	claim,
	entity,
	proposal,
	relationType,
	revelation,
	revision,
	universe,
	user
} from '@canonry/db/schema';
import type { ShippedEntityKind } from '@canonry/db/schema';
import { readAliases, type EntityAlias } from '@canonry/lang';
import type { Caller, ToolContext } from './context.js';

export function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

export const SECRET_SENTENCE = 'Aldric Vane is secretly the heir of the Drowned Concord.';

const ALDRIC_BODY = [
	'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.',
	'He now serves the [[Ashen Ledger]].',
	'',
	':::secret',
	SECRET_SENTENCE,
	':::',
	''
].join('\n');

export interface World {
	db: Db;
	universeId: string;
	otherUniverseId: string;
	ownerId: string;
	/** Entries by short name. */
	e: Record<
		'aldric' | 'watch' | 'valdoria' | 'vault' | 'cairn' | 'rat' | 'session3' | 'session4',
		string
	>;
	/** Claims by short name. */
	c: Record<
		| 'member'
		| 'located'
		| 'statement'
		| 'secret'
		| 'vault'
		| 'vaultAsserted'
		| 'toVault'
		| 'fromVaultText'
		| 'fromCairnText'
		| 'ring'
		| 'unrevealed'
		| 'retracted'
		| 'superseded',
		string
	>;
	/** The revision of Aldric's body the readings point at. */
	aldricRevisionId: string;
	proposals: Record<'update' | 'relation' | 'flag' | 'accepted', string>;
	foreignEntryId: string;
}

export async function predicateId(db: Db, key: string): Promise<string> {
	const [row] = await db
		.select({ id: relationType.id })
		.from(relationType)
		.where(and(eq(relationType.key, key), isNull(relationType.universeId)));
	if (!row) throw new Error(`no shipped predicate "${key}"`);
	return row.id;
}

async function insertUniverse(db: Db, ownerId: string, name: string): Promise<string> {
	const [row] = await db
		.insert(universe)
		.values({ ownerUserId: ownerId, name, slug: unique('universe'), kind: 'homebrew' })
		.returning({ id: universe.id });
	return row!.id;
}

async function insertEntry(
	db: Db,
	universeId: string,
	input: {
		name: string;
		kind: ShippedEntityKind | { kindId: string };
		body?: string;
		/** Plain names (untagged) or `{ text, language }`. */
		aliases?: (string | EntityAlias)[];
		visibility?: 'gm_only' | 'revealable';
	}
): Promise<string> {
	const [row] = await db
		.insert(entity)
		.values({
			universeId,
			slug: unique(input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')),
			name: input.name,
			aliases: readAliases(input.aliases ?? []),
			body: input.body ?? '',
			kindId:
				typeof input.kind === 'string' ? SHIPPED_ENTITY_KIND_ID[input.kind] : input.kind.kindId,
			visibility: input.visibility ?? 'revealable'
		})
		.returning({ id: entity.id });
	return row!.id;
}

async function reveal(db: Db, universeId: string, what: { entityId?: string; claimId?: string }) {
	if (what.entityId) {
		// As from the reveal page with everything ticked: the players learn the entry with its
		// other names.
		const offer = (await revealOffer(db, universeId, what.entityId))!;
		await revealChosen(db, {
			universeId,
			entityId: what.entityId,
			sessionEntityId: null,
			sentences: offer.parts.flatMap((part) =>
				part.kind === 'sentence' && part.fence === null ? [part.key] : []
			),
			headings: offer.parts.flatMap((part) => (part.kind === 'heading' ? [part.key] : [])),
			claimIds: [],
			names: offer.otherNames.map((alias) => alias.text),
			title: true
		});
		return;
	}
	try {
		await revealClaimLive(db, { universeId, claimId: what.claimId! });
	} catch (error) {
		if (!(error instanceof ClaimSentenceHiddenError || error instanceof EntryHiddenError)) {
			throw error;
		}
		// The record of a reveal whose sentence sits in a fence, or of a GM-only entry: the reads have to withhold it
		// whatever wrote the row.
		await db.insert(revelation).values({
			universeId,
			kind: 'claim',
			claimId: what.claimId!,
			confirmedAt: new Date()
		});
	}
}

function spanOf(body: string, text: string): { spanStart: number; spanEnd: number } {
	const at = body.indexOf(text);
	if (at < 0) throw new Error(`"${text}" is not in the body`);
	return { spanStart: at, spanEnd: at + text.length };
}

/**
 * One world with every case the read tools have to tell apart:
 *
 * - Aldric Vane (character, discovered) with a `:::secret` block; the Harbour Watch (faction) and
 *   Valdoria (place), discovered; Cairnmouth (place), not discovered; The Hidden Vault (place,
 *   `gm_only`); The Gilded Rat (a universe kind `tavern` under place, not discovered); two sessions.
 * - Twelve claims: one read from inside the secret; three about the GM-only vault (it as subject
 *   read from its text, as subject asserted, and as object); one between discovered entries but
 *   read from the vault's text and one read from an undiscovered entry's; a value the GM asserted
 *   with no sentence; one never revealed; one retracted and one superseded.
 * - A pending update, a pending relation, a pending audit flag and an accepted update.
 * - A second universe with one entry, to prove nothing crosses.
 */
export async function seedWorld(db: Db): Promise<World> {
	const [owner] = await db
		.insert(user)
		.values({
			id: unique('user'),
			name: 'Test GM',
			email: `${unique('gm')}@canonry.invalid`,
			emailVerified: true
		})
		.returning({ id: user.id });
	const ownerId = owner!.id;
	const universeId = await insertUniverse(db, ownerId, 'Valdoria Reach');
	const otherUniverseId = await insertUniverse(db, ownerId, 'Elsewhere');

	const aldric = await insertEntry(db, universeId, {
		name: 'Aldric Vane',
		kind: 'character',
		body: ALDRIC_BODY,
		aliases: [{ text: 'Captain Vane', language: 'en' }]
	});
	const watch = await insertEntry(db, universeId, {
		name: 'Harbour Watch',
		kind: 'faction',
		// Names the two places nobody has discovered, so the players have heard of them (LOR-1975).
		body: 'The Harbour Watch keeps the quays of Valdoria. Its men drink at [[The Gilded Rat]] and sail to [[Cairnmouth]].'
	});
	const valdoria = await insertEntry(db, universeId, {
		name: 'Valdoria',
		kind: 'place',
		body: 'Valdoria is a port city on the Sable Strait.'
	});
	const vault = await insertEntry(db, universeId, {
		name: 'The Hidden Vault',
		kind: 'place',
		body: 'The hidden vault holds the Concord crown.',
		visibility: 'gm_only'
	});
	const cairn = await insertEntry(db, universeId, {
		name: 'Cairnmouth',
		kind: 'place',
		body: 'Cairnmouth is a fishing village north of the strait.'
	});
	const tavern = await createEntityKind(db, universeId, { label: 'Tavern', parentKey: 'place' });
	const rat = await insertEntry(db, universeId, {
		name: 'The Gilded Rat',
		kind: { kindId: tavern.id },
		body: 'An inn in the Lantern Quarter.',
		aliases: [{ text: 'The 100% Rat', language: 'en' }]
	});
	const session3 = await insertEntry(db, universeId, {
		name: 'Session 3',
		kind: 'session',
		body: 'The party reached Valdoria.'
	});
	const session4 = await insertEntry(db, universeId, {
		name: 'Session 4',
		kind: 'session',
		body: 'The party met Aldric.'
	});
	const foreign = await insertEntry(db, otherUniverseId, {
		name: 'Foreign Keep',
		kind: 'place',
		body: 'A keep in another world.'
	});

	for (const id of [aldric, watch, valdoria]) await reveal(db, universeId, { entityId: id });

	const [rev] = await db
		.insert(revision)
		.values({
			universeId,
			entityId: aldric,
			authorKind: 'human',
			name: 'Aldric Vane',
			body: ALDRIC_BODY
		})
		.returning({ id: revision.id });
	const aldricRevisionId = rev!.id;
	const [vaultRev] = await db
		.insert(revision)
		.values({
			universeId,
			entityId: vault,
			authorKind: 'human',
			name: 'The Hidden Vault',
			body: 'The hidden vault holds the Concord crown.'
		})
		.returning({ id: revision.id });

	const memberOf = await predicateId(db, 'member_of');
	const locatedIn = await predicateId(db, 'located_in');
	const partOf = await predicateId(db, 'part_of');
	const statement = await predicateId(db, 'statement');

	async function addClaim(values: Partial<typeof claim.$inferInsert> & { predicateId: string }) {
		const [row] = await db
			.insert(claim)
			.values({
				universeId,
				subjectEntityId: aldric,
				sourceKind: 'gm',
				authorKind: 'human',
				...values
			})
			.returning({ id: claim.id });
		return row!.id;
	}

	const member = await addClaim({
		predicateId: memberOf,
		subjectEntityId: aldric,
		objectEntityId: watch,
		sourceKind: 'reading',
		sourceRevisionId: aldricRevisionId,
		...spanOf(
			ALDRIC_BODY,
			'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.'
		)
	});
	const located = await addClaim({
		predicateId: locatedIn,
		subjectEntityId: watch,
		objectEntityId: valdoria
	});
	const serves = await addClaim({
		predicateId: statement,
		objectLiteral: { value: 'serves the Ashen Ledger', lang: 'en' },
		sourceKind: 'reading',
		sourceRevisionId: aldricRevisionId,
		...spanOf(ALDRIC_BODY, 'He now serves the [[Ashen Ledger]].')
	});
	const secret = await addClaim({
		predicateId: statement,
		objectLiteral: { value: 'heir of the Drowned Concord', lang: 'en' },
		sourceKind: 'reading',
		sourceRevisionId: aldricRevisionId,
		...spanOf(ALDRIC_BODY, SECRET_SENTENCE)
	});
	const vaultClaim = await addClaim({
		predicateId: partOf,
		subjectEntityId: vault,
		objectEntityId: valdoria,
		sourceKind: 'reading',
		sourceRevisionId: vaultRev!.id,
		...spanOf(
			'The hidden vault holds the Concord crown.',
			'The hidden vault holds the Concord crown.'
		)
	});
	// A GM-only subject and a GM-only object, each asserted by the GM with no sentence behind it,
	// so nothing but the entry's own visibility can hide them from a viewer.
	const vaultAsserted = await addClaim({
		predicateId: partOf,
		subjectEntityId: vault,
		objectEntityId: valdoria
	});
	const toVault = await addClaim({
		predicateId: partOf,
		subjectEntityId: valdoria,
		objectEntityId: vault
	});
	// Between two entries the players know, but read from the GM-only vault's own text.
	const fromVaultText = await addClaim({
		predicateId: locatedIn,
		subjectEntityId: watch,
		objectEntityId: valdoria,
		// Holds up to the first session only.
		validTo: 1,
		sourceKind: 'reading',
		sourceRevisionId: vaultRev!.id,
		...spanOf(
			'The hidden vault holds the Concord crown.',
			'The hidden vault holds the Concord crown.'
		)
	});
	// Between two discovered entries, but read from an entry the players have not discovered.
	const [cairnRev] = await db
		.insert(revision)
		.values({
			universeId,
			entityId: cairn,
			authorKind: 'human',
			name: 'Cairnmouth',
			body: 'Cairnmouth is a fishing village north of the strait.'
		})
		.returning({ id: revision.id });
	const fromCairnText = await addClaim({
		predicateId: partOf,
		subjectEntityId: valdoria,
		objectEntityId: cairn,
		sourceKind: 'reading',
		sourceRevisionId: cairnRev!.id,
		...spanOf(
			'Cairnmouth is a fishing village north of the strait.',
			'Cairnmouth is a fishing village north of the strait.'
		)
	});
	// A value the GM asserted, with no sentence: revealed, but the players' wiki shows a value
	// only with the sentence it came from.
	const ring = await addClaim({
		predicateId: statement,
		subjectEntityId: watch,
		objectLiteral: { value: 'wears a silver ring', lang: 'en' },
		// Holds from the second session on.
		validFrom: 2
	});
	const unrevealed = await addClaim({
		predicateId: partOf,
		subjectEntityId: cairn,
		objectEntityId: valdoria
	});
	const retracted = await addClaim({
		predicateId: statement,
		objectLiteral: { value: 'a retracted statement' },
		status: 'retracted'
	});
	const superseded = await addClaim({
		predicateId: statement,
		objectLiteral: { value: 'a superseded statement' },
		status: 'superseded'
	});
	for (const id of [
		member,
		located,
		serves,
		secret,
		vaultClaim,
		vaultAsserted,
		toVault,
		fromVaultText,
		fromCairnText,
		ring,
		retracted,
		superseded
	]) {
		await reveal(db, universeId, { claimId: id });
	}

	const [update, relation, flag, accepted] = await db
		.insert(proposal)
		.values([
			{
				universeId,
				trigger: 'ask',
				kind: 'update',
				targetEntityId: aldric,
				patch: { body: 'Aldric Vane was dismissed.' },
				rationale: 'Ask drafted this from a question.',
				evidence: [{ kind: 'instruction', instruction: 'Say when Aldric was dismissed.' }]
			},
			{
				universeId,
				trigger: 'save',
				kind: 'relation',
				targetEntityId: watch,
				relatedEntityId: aldric,
				relationTypeId: memberOf,
				patch: {},
				rationale: 'The Watch is named in the entry.',
				evidence: [
					{
						kind: 'mention',
						direction: 'forward',
						matchedText: 'Harbour Watch',
						sourceSentence:
							'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.'
					},
					{ kind: 'relation', hops: 2, path: ['Aldric Vane', 'Harbour Watch'] }
				]
			},
			{
				universeId,
				trigger: 'audit',
				kind: 'flag',
				targetEntityId: aldric,
				relatedEntityId: watch,
				patch: {},
				rationale: 'These two sentences may disagree about who dismissed him.',
				evidence: [
					{
						entityId: aldric,
						entityName: 'Aldric Vane',
						statement: 'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.',
						spanStart: 0,
						spanEnd: 72
					},
					{
						entityId: watch,
						entityName: 'Harbour Watch',
						statement: 'The Harbour Watch keeps the quays of Valdoria.',
						spanStart: 0,
						spanEnd: 46
					}
				]
			},
			{
				universeId,
				trigger: 'ask',
				kind: 'update',
				targetEntityId: valdoria,
				patch: {},
				outcome: 'accepted',
				rationale: 'Already decided.',
				evidence: []
			}
		])
		.returning({ id: proposal.id });

	return {
		db,
		universeId,
		otherUniverseId,
		ownerId,
		e: { aldric, watch, valdoria, vault, cairn, rat, session3, session4 },
		c: {
			member,
			located,
			statement: serves,
			secret,
			vault: vaultClaim,
			vaultAsserted,
			toVault,
			fromVaultText,
			fromCairnText,
			ring,
			unrevealed,
			retracted,
			superseded
		},
		aldricRevisionId,
		proposals: {
			update: update!.id,
			relation: relation!.id,
			flag: flag!.id,
			accepted: accepted!.id
		},
		foreignEntryId: foreign
	};
}

export function contextFor(
	world: World,
	role: Caller['role'],
	overrides: Partial<ToolContext> = {}
): ToolContext {
	return {
		db: world.db,
		universe: { id: world.universeId, baseUniverseId: null },
		caller: { userId: world.ownerId, role },
		locale: 'en',
		origin: 'loremaster',
		retrieval: null,
		...overrides
	};
}
