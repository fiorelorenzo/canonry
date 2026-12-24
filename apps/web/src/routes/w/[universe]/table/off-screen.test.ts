/**
 * LOR-1795: the table screen is in front of the players. Words from a `:::secret` or a
 * `:::gmnote` block never reach it, and a GM-only entry is named, marked, and says nothing.
 * Drives the declare route, the table's own load and the instant search over real Postgres.
 */
import { randomUUID } from 'node:crypto';
import { acceptProposal, and, closeDb, createDb, eq, isNull, type Db } from '@canonry/db';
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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PinCard } from '#lib/components/table/types.ts';
import { load } from './+layout.server.js';
import { instantSearch } from './_server/search.js';
import { POST } from './context/+server.js';
import type { LayoutServerData } from './$types';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const OPEN = 'Aldric drinks at the Gilded Rat every night.';
const SECRET = 'Aldric poisoned the old duke with Mole.';
const SERVES = 'He takes silver from the Ledger.';
const NOTE = 'Aldric answers to the Knives, kill him in act two.';
const ALDRIC_BODY = `${OPEN}\n\n:::secret\n${SECRET}\n${SERVES}\n:::\n\n:::gmnote\n${NOTE}\n:::`;

/** Nothing of these may be on the screen, nor the entries only a fence ties to the place. */
const KEPT = [
	'poisoned',
	'act two',
	'Mole',
	'Knives',
	'Ledger',
	'Red Hand',
	'cellar',
	'patron is in debt',
	'already dead'
];

describe('the table screen keeps secrets off', () => {
	let db: Db;
	const userId = `off-screen-${randomUUID()}`;
	const slug = `off-screen-${randomUUID().slice(0, 8)}`;
	let universeId: string;
	const ids: Record<string, string> = {};
	let sceneId: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
		const [uni] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Off screen', slug, kind: 'homebrew' })
			.returning();
		universeId = uni!.id;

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
				link('bram', foundIn, 'rat')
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
		sceneId = scene!.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	const event = (place: string, locale: 'en' | 'it') => ({
		request: new Request('http://localhost/w/x/table/context', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				placeEntityId: ids[place],
				sessionEntityId: null,
				workNodeId: sceneId
			})
		}),
		params: { universe: slug },
		locals: { user: { id: userId }, locale }
	});

	const declare = async (place: string, locale: 'en' | 'it' = 'en') => {
		const res = await POST(event(place, locale) as unknown as Parameters<typeof POST>[0]);
		return (await res.json()) as { pinned: PinCard[] };
	};

	const screen = async (place: string, locale: 'en' | 'it' = 'en') => {
		await declare(place, locale);
		const data = await load(event(place, locale) as unknown as Parameters<typeof load>[0]);
		return data as LayoutServerData;
	};

	it.each(['en', 'it'] as const)('sends no kept word to the screen (%s)', async (locale) => {
		const declared = await declare('rat', locale);
		const loaded = await screen('rat', locale);

		for (const shown of [JSON.stringify(declared), JSON.stringify(loaded)]) {
			for (const word of KEPT) expect(shown).not.toContain(word);
		}
		// Who is here: not the one a secret alone ties to the place.
		expect(loaded.pins.map((pin) => pin.name).sort()).toEqual([
			'Aldric',
			'Bram',
			'Cultist',
			'Sennah',
			'The Lantern'
		]);
	});

	it('keeps the open claims of an entry that holds a secret, and drops its brief', async () => {
		const { pins } = await screen('rat');
		const aldric = pins.find((pin) => pin.name === 'Aldric')!;

		expect(aldric.onlyYou).toBe(false);
		expect(aldric.warm).toEqual({ status: 'withheld' });
		expect(aldric.knows).toContainEqual(expect.objectContaining({ kind: 'fact', value: OPEN }));
		expect(aldric.knows.filter((line) => line.kind === 'fact')).toHaveLength(1);
	});

	it('judges an accepted claim by what its proposal quoted', async () => {
		const { pins } = await screen('rat');
		const aldric = pins.find((pin) => pin.name === 'Aldric')!;

		const factions = aldric.knows.flatMap((line) => ('other' in line ? [line.other] : []));
		expect(factions).toEqual(['Gilded Rat', 'The Lantern']);
		expect(pins.map((pin) => pin.name)).toContain('The Lantern');
	});

	it('names a GM-only entry with its mark, and says nothing of it', async () => {
		const { pins } = await screen('rat');
		const cultist = pins.find((pin) => pin.name === 'Cultist')!;

		expect(cultist).toMatchObject({
			onlyYou: true,
			warm: { status: 'withheld' },
			knows: [],
			via: null
		});
		const bram = pins.find((pin) => pin.name === 'Bram')!;
		expect(bram.knows.map((line) => ('other' in line ? line.other : line.value))).toEqual([
			'Gilded Rat'
		]);
		const sennah = pins.find((pin) => pin.name === 'Sennah')!;
		expect(sennah.warm).toMatchObject({ status: 'ready', text: 'Sennah runs the room.' });
		// Nor does another row say what ties it to the GM-only one.
		expect(sennah.knows.map((line) => ('other' in line ? line.other : line.value))).toEqual([
			'Gilded Rat'
		]);
	});

	it('shows a place its own words only when nothing in them is kept', async () => {
		const rat = await screen('rat');
		// A secret ties somebody to it, and its neighbours hold secrets.
		expect(rat.placeBrief).toEqual({ status: 'withheld' });
		expect(rat.placeContext).toEqual({ status: 'withheld' });
		expect(rat.scene?.excerpt).toBe('The room is loud.');
		expect(rat.context?.placeOnlyYou).toBe(false);

		const quay = await screen('quay');
		expect(quay.placeBrief).toMatchObject({ status: 'ready', text: 'Wet and busy.' });

		const vault = await screen('vault');
		expect(vault.placeBrief).toEqual({ status: 'withheld' });
		expect(vault.context?.placeOnlyYou).toBe(true);
		expect(vault.places.find((place) => place.name === 'Vault')?.onlyYou).toBe(true);
		expect(vault.places.find((place) => place.name === 'Gilded Rat')?.onlyYou).toBe(false);
	});

	it('finds a GM-only entry by name, marked, with no sentence and no other name', async () => {
		await db
			.update(entity)
			.set({ aliases: [{ text: 'The Duke killer', language: null }] })
			.where(eq(entity.id, ids.cultist!));
		const [cultist] = await instantSearch(db, universeId, 'The Duke');
		expect(cultist).toMatchObject({
			name: 'Cultist',
			onlyYou: true,
			excerpt: '',
			aliases: [],
			matchedAlias: null
		});

		const [aldric] = await instantSearch(db, universeId, 'Aldric');
		expect(aldric).toMatchObject({ onlyYou: false, excerpt: OPEN });
	});
});
