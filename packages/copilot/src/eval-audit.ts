/**
 * The eval worlds as a database a save would read them from (LOR-1307). The propagation corpus
 * carries relations and no sentences, and the audit pairs the sentences claims were read from, so
 * this says which sentence a reading would have taken each claim from, and what it would claim of
 * the sentence each case adds. A sentence is named by its entry and its place in it, which the
 * Italian and mixed twins share with their originals. Not a `*.test.ts` file on purpose.
 */
import { eq, isNull, refreshDerivedClaims, type Db } from '@canonry/db';
import { claim, relationType, revision } from '@canonry/db/schema';
import type { PropagationCase, PropagationWorld } from '@canonry/eval';
import { fenceSafeSentences } from '@canonry/lang';
import { freshStatements, semanticDiff } from './diff.js';
import { insertEntity, insertHomebrewUniverse, insertUser } from './test-helpers.js';

/** A claim and the sentence it is read from: that entry's sentence at that place. */
type Standing = readonly [entry: string, at: number, subject: string, key: string, object: string];
type Added = readonly [subject: string, key: string, object: string];

const STANDING: Readonly<Record<string, readonly Standing[]>> = {
	'valdoria-reach': [
		['aldric-vane', 0, 'the-ashen-ledger', 'employs', 'aldric-vane'],
		['mother-sennah', 0, 'mother-sennah', 'owns', 'the-gilded-rat'],
		['corvin-ashe', 0, 'the-ashen-ledger', 'employs', 'corvin-ashe'],
		['iselde-wrenn', 1, 'iselde-wrenn', 'appointed', 'aldric-vane'],
		['the-gilded-rat', 1, 'mother-sennah', 'owns', 'the-gilded-rat'],
		['cairnmouth', 2, 'aldric-vane', 'commands', 'the-valdoria-watch'],
		['la-casa-dei-mercanti', 0, 'la-casa-dei-mercanti', 'located_in', 'valdoria']
	],
	'brackwater-mire': [
		['ysolt-corr', 0, 'ysolt-corr', 'located_in', 'brackwater-landing'],
		['ysolt-corr', 0, 'ysolt-corr', 'member_of', 'the-toll-wardens'],
		['brant-kessel', 0, 'brant-kessel', 'commands', 'the-drowned-chart'],
		['old-tavey', 0, 'old-tavey', 'located_in', 'brackwater-landing'],
		['the-toll-wardens', 0, 'the-toll-wardens', 'located_in', 'the-sunken-road'],
		['the-ledger-stone', 0, 'the-ledger-stone', 'located_in', 'brackwater-landing']
	],
	'thornwick-college': [
		['rook-adair', 0, 'rook-adair', 'located_in', 'thornwick-college'],
		['rook-adair', 0, 'magister-corin-fell', 'commands', 'rook-adair'],
		['magister-corin-fell', 0, 'magister-corin-fell', 'owns', 'the-sunken-vault'],
		['magister-corin-fell', 1, 'provost-wenna-dael', 'commands', 'magister-corin-fell'],
		['the-sunken-vault', 0, 'the-sunken-vault', 'part_of', 'thornwick-college'],
		['the-cracked-astrolabe', 0, 'the-cracked-astrolabe', 'located_in', 'the-sunken-vault']
	],
	'the-watch-hub': ['ada', 'bram', 'cyn', 'dov', 'esk', 'fen'].map((member): Standing => [
		member,
		0,
		member,
		'member_of',
		'the-watch'
	])
};

/** What the sentence each case adds claims; the cases not named add none. A reading is given the
 * benefit of the doubt, so that the count errs towards more pairs, not fewer. */
const ADDED: Readonly<Record<string, readonly Added[]>> = {
	'aldric-appointment-review': [['iselde-wrenn', 'appointed', 'aldric-vane']],
	'brant-bribes-toll-keeper': [['brant-kessel', 'employs', 'ysolt-corr']],
	'provost-summons-fell': [['provost-wenna-dael', 'commands', 'magister-corin-fell']],
	'brann-joins': [['brann', 'member_of', 'the-watch']],
	'watch-answers': [['iselde', 'commands', 'the-watch']],
	'ada-takes-orders': [['iselde', 'commands', 'ada']]
};

const MEMBERS = ['ada', 'bram', 'cyn', 'dov', 'esk', 'fen'];
const named = (slug: string) => `${slug[0]!.toUpperCase()}${slug.slice(1)}`;

/** A faction with six members and one entry nothing ties to it, which the corpus has no case of:
 * a hub is where sharing an object is normal. */
export const watchHub: PropagationWorld = {
	id: 'the-watch-hub',
	name: 'The Watch',
	entities: [
		{ type: 'faction', slug: 'the-watch', name: 'The Watch', body: 'They keep the north gate.' },
		{ type: 'character', slug: 'iselde', name: 'Iselde', body: 'Magistrate of the harbour.' },
		{ type: 'character', slug: 'brann', name: 'Brann', body: 'A porter.' },
		...MEMBERS.map((slug) => ({
			type: 'character' as const,
			slug,
			name: named(slug),
			body: `${named(slug)} is sworn to the Watch.`
		}))
	],
	relations: MEMBERS.map((from) => ({ from, label: 'member of', to: 'the-watch' })),
	cases: [
		{
			id: 'brann-joins',
			editSummary: 'Brann: joined the Watch.',
			editedEntitySlug: 'brann',
			editedBody: 'A porter. Brann joined the Watch after Iselde sent him.',
			expected: ['the-watch', 'iselde'],
			mustNotPropose: MEMBERS,
			rationale: 'Six others share the faction; none of them is in question.'
		},
		{
			id: 'watch-answers',
			editSummary: 'The Watch: now answers to Iselde.',
			editedEntitySlug: 'the-watch',
			editedBody: 'They keep the north gate. The Watch now answers to Iselde.',
			expected: ['iselde'],
			mustNotPropose: MEMBERS,
			rationale: 'The untied entry the sentence names is the one to look at.'
		},
		{
			id: 'ada-takes-orders',
			editSummary: 'Ada: takes her orders from Iselde.',
			editedEntitySlug: 'ada',
			editedBody: 'Ada is sworn to the Watch. She now takes her orders from Iselde.',
			expected: ['iselde'],
			mustNotPropose: MEMBERS.slice(1),
			rationale: 'Her comrades are not in question.'
		}
	]
};

export interface SeededSave {
	universeId: string;
	editedId: string;
	oldBody: string;
	slugOf: ReadonlyMap<string, string>;
}

/** One universe holding `world` as it is right after `change` was saved and read. */
export async function seedSave(
	db: Db,
	world: PropagationWorld,
	change: PropagationCase
): Promise<SeededSave> {
	const owner = await insertUser(db);
	const universe = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
	const predicates = new Map(
		(await db.select().from(relationType).where(isNull(relationType.universeId))).map((row) => [
			row.key,
			row.id
		])
	);
	const edited = change.editedEntitySlug;
	const oldBody = world.entities.find((entry) => entry.slug === edited)!.body;

	const idOf = new Map<string, string>();
	const revisionOf = new Map<string, { id: string; body: string }>();
	for (const entry of world.entities) {
		const body = entry.slug === edited ? change.editedBody : entry.body;
		const row = await insertEntity(db, universe.id, {
			type: entry.type,
			name: entry.name,
			aliases: entry.aliases ?? [],
			body
		});
		idOf.set(entry.slug, row.id);
		const [saved] = await db
			.insert(revision)
			.values({
				universeId: universe.id,
				entityId: row.id,
				authorKind: 'human',
				authorUserId: owner.id,
				name: entry.name,
				body
			})
			.returning();
		revisionOf.set(entry.slug, { id: saved!.id, body });
	}

	const tie = async (
		subject: string,
		key: string,
		object: string,
		source?: { entry: string; sentence: string }
	) => {
		const from = source ? revisionOf.get(source.entry)! : null;
		const start = from ? from.body.indexOf(source!.sentence) : -1;
		if (from && start < 0) throw new Error(`${world.id}: no sentence ${source!.sentence}`);
		await db.insert(claim).values({
			universeId: universe.id,
			subjectEntityId: idOf.get(subject)!,
			predicateId: predicates.get(key)!,
			objectEntityId: idOf.get(object)!,
			sourceKind: from ? 'reading' : 'gm',
			authorKind: 'human',
			...(from
				? { sourceRevisionId: from.id, spanStart: start, spanEnd: start + source!.sentence.length }
				: {})
		});
	};

	const original = Object.keys(STANDING).find((id) => world.id.startsWith(id))!;
	const read = new Set<string>();
	for (const [entry, at, subject, key, object] of STANDING[original]!) {
		const sentence = fenceSafeSentences(world.entities.find((e) => e.slug === entry)!.body)[at];
		if (sentence === undefined) throw new Error(`${world.id}: ${entry} has no sentence ${at}`);
		await tie(subject, key, object, { entry, sentence });
		read.add(`${subject}|${key}|${object}`);
	}
	// A relation no sentence states was asserted by the GM.
	for (const relation of world.relations) {
		const key = relation.label.replaceAll(' ', '_');
		if (!read.has(`${relation.from}|${key}|${relation.to}`)) {
			await tie(relation.from, key, relation.to);
		}
	}
	const [sentence] = freshStatements(semanticDiff(oldBody, change.editedBody));
	for (const [subject, key, object] of ADDED[change.id] ?? []) {
		await tie(subject, key, object, { entry: edited, sentence: sentence! });
	}
	// As the writers of claims do: derived claims, then the flags the rules raise.
	await refreshDerivedClaims(db, universe.id);

	return {
		universeId: universe.id,
		editedId: idOf.get(edited)!,
		oldBody,
		slugOf: new Map([...idOf].map(([slug, id]) => [id, slug]))
	};
}
