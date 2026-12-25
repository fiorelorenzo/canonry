/**
 * A world whose table has something to keep from the players in every way there is: fences, a
 * GM-only entry, claims read, accepted and imported from a secret, a kept link and an
 * unanswered one. Shared by the tests of the table screen and of its links.
 */
import { randomUUID } from 'node:crypto';
import { acceptProposal, and, eq, isNull, type Db } from '@canonry/db';
import {
	claim,
	claimPremise,
	entity,
	entitySourceRef,
	proposal,
	relationType,
	revision,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user,
	warmArtifact,
	work,
	workNode
} from '@canonry/db/schema';

export const OPEN = 'Aldric drinks at the Gilded Rat every night.';
const SECRET = 'Aldric poisoned the old duke with [[Mole]].';
const SERVES = 'He takes silver from the Ledger.';
const NOTE = 'Aldric answers to the Knives, kill him in act two.';
const ALDRIC_BODY = `${OPEN}\nHe owes [[Sennah]] a round.\n\n:::secret\n${SECRET}\n${SERVES}\n:::\n\n:::gmnote\n${NOTE}\n:::`;

/** Nothing of these may be on the screen, nor the entries only a fence ties to the place. */
export const KEPT = [
	'poisoned',
	'act two',
	'Mole',
	'Knives',
	'Ledger',
	'Red Hand',
	'Pact',
	'cellar',
	'patron is in debt',
	'already dead'
];

export async function screenWorld(db: Db) {
	const userId = `off-screen-${randomUUID()}`;
	const slug = `off-screen-${randomUUID().slice(0, 8)}`;
	const ids: Record<string, string> = {};

	await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
	const [uni] = await db
		.insert(universe)
		.values({ ownerUserId: userId, name: 'Off screen', slug, kind: 'homebrew' })
		.returning();
	const universeId = uni!.id;

	const add = async (
		key: string,
		name: string,
		kind: 'place' | 'character' | 'faction',
		body: string,
		visibility: 'revealable' | 'gm_only' = 'revealable'
	) => {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID[kind],
				name,
				slug: key,
				body,
				visibility
			})
			.returning();
		ids[key] = row!.id;
	};
	await add('rat', 'Gilded Rat', 'place', 'A low room under the bridge.');
	await add('aldric', 'Aldric', 'character', ALDRIC_BODY);
	await add('sennah', 'Sennah', 'character', 'Sennah pours the drinks.');
	await add('mole', 'Mole', 'character', 'A quiet man.');
	await add('ledger', 'The Ledger', 'faction', 'A bank.');
	await add('lantern', 'The Lantern', 'faction', 'A club.');
	await add('hand', 'The Red Hand', 'faction', 'A gang.');
	await add('bram', 'Bram', 'character', 'Bram sweeps the floor.');
	await add('pact', 'The Pact', 'faction', 'An oath.');
	await add('quay', 'Long Quay', 'place', 'Barges and ropes.');
	await add('knives', 'The Knives', 'faction', 'A guild.');
	await add('cultist', 'Cultist', 'character', 'The cultist waits in the cellar.', 'gm_only');
	await add('vault', 'Vault', 'place', ':::gmnote\nThe patron is in debt.\n:::', 'gm_only');

	const [read] = await db
		.insert(revision)
		.values({
			universeId,
			entityId: ids.aldric!,
			name: 'Aldric',
			authorKind: 'human',
			authorUserId: userId,
			body: ALDRIC_BODY
		})
		.returning();
	const spanOf = (sentence: string) => {
		const spanStart = ALDRIC_BODY.indexOf(sentence);
		return { sourceRevisionId: read!.id, spanStart, spanEnd: spanStart + sentence.length };
	};

	const predicate = async (label: string, inverseLabel: string) => {
		const [row] = await db
			.insert(relationType)
			.values({
				universeId,
				label,
				inverseLabel,
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['place', 'character', 'faction']
			})
			.returning();
		return row!.id;
	};
	const foundIn = await predicate('found in', 'holds');
	const worksFor = await predicate('works for', 'employs');
	const [statement] = await db
		.select({ id: relationType.id })
		.from(relationType)
		.where(and(eq(relationType.key, 'statement'), isNull(relationType.universeId)));

	const stated = { universeId, sourceKind: 'gm', authorKind: 'human' } as const;
	const link = (from: string, predicateId: string, to: string) => ({
		...stated,
		predicateId,
		subjectEntityId: ids[from]!,
		objectEntityId: ids[to]!
	});
	const says = (text: string) => ({
		...stated,
		predicateId: statement!.id,
		subjectEntityId: ids.aldric!,
		objectLiteral: { kind: 'text' as const, value: text },
		...spanOf(text)
	});
	const rows = await db
		.insert(claim)
		.values([
			{ ...link('aldric', foundIn, 'rat'), ...spanOf(OPEN) },
			says(OPEN),
			says(SECRET),
			says(NOTE),
			{ ...link('mole', foundIn, 'rat'), ...spanOf(SECRET) },
			{ ...link('aldric', worksFor, 'knives'), ...spanOf(NOTE) },
			link('sennah', foundIn, 'rat'),
			link('sennah', worksFor, 'cultist'),
			link('cultist', foundIn, 'rat'),
			link('bram', foundIn, 'rat'),
			// LOR-1895: one the GM keeps, and one made before the question that nobody answered.
			{ ...link('aldric', worksFor, 'pact'), gmOnly: true },
			{ ...link('aldric', worksFor, 'bram'), gmOnly: null }
		])
		.returning();
	// Claims the GM accepted: no revision of their own, so the proposal's evidence says where
	// they were read.
	const accept = async (to: string, trigger: 'manual' | 'import', evidence: unknown) => {
		const [filed] = await db
			.insert(proposal)
			.values({
				universeId,
				trigger,
				kind: 'relation',
				targetEntityId: ids.aldric!,
				relationTypeId: worksFor,
				relatedEntityId: ids[to]!,
				patch: {},
				evidence
			})
			.returning();
		await acceptProposal(db, { proposalId: filed!.id, decidedBy: userId });
	};
	const quoting = (quote: string) => [
		{ kind: 'entry_quote', entityId: ids.aldric, entityName: 'Aldric', quote }
	];
	await accept('ledger', 'manual', quoting(SERVES));
	await accept('lantern', 'manual', quoting(OPEN));
	// An import keeps no words, only where it read them: the document that made Aldric.
	await db.insert(entitySourceRef).values({
		universeId,
		entityId: ids.aldric!,
		sourceSystem: 'markdown',
		externalId: 'vault/aldric.md',
		contentHash: 'h'
	});
	await accept('hand', 'import', {
		documentId: 'd',
		sourceRef: { documentId: 'd', path: 'vault/aldric.md' },
		evidenceSpan: { start: 0, end: 10 }
	});

	const secretTie = rows[4]!;
	// A rule's claim standing on a secret one is as secret as its premise.
	await db.transaction(async (tx) => {
		const [derived] = await tx
			.insert(claim)
			.values({
				...link('bram', worksFor, 'mole'),
				sourceKind: 'derived',
				rule: 'inverse'
			})
			.returning();
		await tx
			.insert(claimPremise)
			.values({ claimId: derived!.id, premiseId: secretTie.id, position: 0 });
	});

	await db.insert(warmArtifact).values(
		[
			['brief', 'aldric', 'Aldric, who poisoned the duke.'],
			['brief', 'sennah', 'Sennah runs the room.'],
			['brief', 'cultist', 'The cultist in the cellar.'],
			['brief', 'rat', 'Warm, and Mole sleeps upstairs.'],
			['brief', 'quay', 'Wet and busy.'],
			['context_pack', 'rat', 'Around: Aldric, who poisoned the duke.'],
			['brief', 'vault', 'The patron is in debt.']
		].map(([kind, key, text]) => ({
			universeId,
			kind: kind as 'brief' | 'context_pack',
			subjectEntityId: ids[key!]!,
			payload: { text },
			fingerprint: `fp-${kind}-${key}`
		}))
	);

	const [adventure] = await db
		.insert(work)
		.values({ universeId, type: 'campaign', name: 'Act one', slug: 'act-one' })
		.returning();
	const [scene] = await db
		.insert(workNode)
		.values({
			workId: adventure!.id,
			kind: 'scene',
			title: 'The common room',
			body: ':::secret\nThe duke is already dead.\n:::\n\nThe room is loud.'
		})
		.returning();
	const sceneId = scene!.id;

	return { userId, slug, universeId, ids, sceneId };
}
