/**
 * LOR-2263: an entry renamed, given another kind, and its links taken out or added by hand.
 */
import { randomUUID } from 'node:crypto';
import { eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/client.js';
import { createEntityUnlessNamed, createEntity, saveEntityBody } from '../src/queries/entities.js';
import {
	EntryChangedError,
	EntryKindUnconfirmedError,
	EntryNameTakenError,
	renameEntity,
	setEntityKind
} from '../src/queries/entry-identity.js';
import {
	changeLinks,
	LinkExistsError,
	LinkRefusedError,
	LinkUndoError,
	undoLinkChange
} from '../src/queries/entry-links.js';
import { setLinkMark } from '../src/queries/link-marks.js';
import { relationsFor } from '../src/queries/relations.js';
import { user } from '../src/schema/auth.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { readingCorrection } from '../src/schema/reading-correction.js';
import { relationType } from '../src/schema/relation.js';
import { universe } from '../src/schema/universe.js';
import { TEST_DATABASE_URL } from './env.js';

describe('changing an entry after it was made (LOR-2263)', () => {
	let db: Db;
	let userId: string;
	let universeId: string;
	const predicates = new Map<string, string>();

	beforeAll(async () => {
		db = createDb(TEST_DATABASE_URL, { max: 6 });
		userId = randomUUID();
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
		const [world] = await db
			.insert(universe)
			.values({
				name: 'Identity',
				slug: `identity-${randomUUID().slice(0, 8)}`,
				ownerUserId: userId,
				kind: 'homebrew'
			})
			.returning();
		universeId = world!.id;
		// The shipped ones: other suites leave verbs of their own worlds under the same keys.
		const shipped = await db.select().from(relationType).where(isNull(relationType.universeId));
		for (const row of shipped) predicates.set(row.key, row.id);
	});

	afterAll(async () => {
		await db.$client.end();
	});

	const entry = (type: string, name = `${type} ${randomUUID().slice(0, 8)}`) =>
		createEntity(db, { universeId, type, name });

	/** An entry with a saved text, and one claim read from its first sentence. */
	async function readLink(subjectId: string, predicate: string, objectId: string, body: string) {
		const [current] = await db.select().from(entity).where(eq(entity.id, subjectId));
		const saved = await saveEntityBody(db, {
			universeId,
			entityId: subjectId,
			entityName: current!.name,
			entityAliases: [],
			authorUserId: userId,
			body,
			current: { language: null, languageSource: 'detected' }
		});
		const [row] = await db
			.insert(claim)
			.values({
				universeId,
				subjectEntityId: subjectId,
				predicateId: predicates.get(predicate)!,
				objectEntityId: objectId,
				sourceKind: 'reading',
				sourceRevisionId: saved.revisionId,
				spanStart: 0,
				spanEnd: body.indexOf('.') + 1,
				authorKind: 'human'
			})
			.returning();
		return row!;
	}

	const statusOf = async (id: string) =>
		(await db.select({ status: claim.status }).from(claim).where(eq(claim.id, id)))[0]!.status;

	it('renames, keeps the address and keeps the old name as another name', async () => {
		const inn = await entry('place', 'Gilded Rat');

		const renamed = await renameEntity(db, {
			universeId,
			entityId: inn.id,
			name: 'Silver Rat',
			authorUserId: userId
		});

		const [row] = await db.select().from(entity).where(eq(entity.id, inn.id));
		expect(row).toMatchObject({
			name: 'Silver Rat',
			slug: 'gilded-rat',
			aliases: [{ text: 'Gilded Rat', language: null }]
		});
		expect(renamed).toMatchObject({ kept: true, before: { name: 'Gilded Rat', aliases: [] } });

		await renameEntity(db, {
			universeId,
			entityId: inn.id,
			name: 'Gilded Rat',
			aliases: [],
			after: renamed!.revisionId!,
			authorUserId: userId
		});
		const [undone] = await db.select().from(entity).where(eq(entity.id, inn.id));
		expect(undone).toMatchObject({ name: 'Gilded Rat', aliases: [] });
	});

	it('refuses a name another entry goes by, and an undo after a later change', async () => {
		const first = await entry('character', 'Aldric Vane');
		const second = await entry('character', 'Sennah');
		await expect(
			renameEntity(db, {
				universeId,
				entityId: second.id,
				name: 'aldric vane',
				authorUserId: userId
			})
		).rejects.toBeInstanceOf(EntryNameTakenError);

		const once = await renameEntity(db, {
			universeId,
			entityId: first.id,
			name: 'Aldric',
			authorUserId: userId
		});
		await renameEntity(db, { universeId, entityId: first.id, name: 'Al', authorUserId: userId });
		await expect(
			renameEntity(db, {
				universeId,
				entityId: first.id,
				name: 'Aldric Vane',
				after: once!.revisionId!,
				authorUserId: userId
			})
		).rejects.toBeInstanceOf(EntryChangedError);
	});

	it('gives one name to one entry when a rename and a creation ask at once', async () => {
		const others = await Promise.all([entry('item'), entry('item'), entry('item')]);
		const name = `Lantern ${randomUUID().slice(0, 8)}`;

		const outcomes = await Promise.allSettled([
			createEntityUnlessNamed(db, { universeId, type: 'item', name }),
			...others.map((each) =>
				renameEntity(db, { universeId, entityId: each.id, name, authorUserId: userId })
			)
		]);

		const holders = await db.select().from(entity).where(eq(entity.name, name));
		expect(holders).toHaveLength(1);
		expect(outcomes.filter((o) => o.status === 'rejected').length).toBeLessThanOrEqual(3);
	});

	it('asks before a kind leaves a claim unadmitted, keeps the claim and undoes', async () => {
		const person = await entry('character');
		const guild = await entry('faction');
		const { added } = await changeLinks(db, {
			universeId,
			entityId: person.id,
			add: { predicateId: predicates.get('member_of')!, direction: 'from', otherId: guild.id },
			userId
		});

		const refused = setEntityKind(db, {
			universeId,
			entityId: person.id,
			kind: 'place',
			accepted: []
		});
		await expect(refused).rejects.toBeInstanceOf(EntryKindUnconfirmedError);
		await expect(refused).rejects.toMatchObject({
			misfits: [{ claimId: added, derived: false, other: guild.name }]
		});

		await setEntityKind(db, { universeId, entityId: person.id, kind: 'place', accepted: [added!] });
		expect(await statusOf(added!)).toBe('active');
		const flags = await db.execute(
			`select 1 from proposal where universe_id = '${universeId}' and kind = 'flag'
				and outcome = 'pending' and evidence ->> 'rule' = 'domain_range'`
		);
		expect(flags.length).toBeGreaterThan(0);

		await setEntityKind(db, {
			universeId,
			entityId: person.id,
			kind: 'character',
			accepted: 'all'
		});
		const after = await db.execute(
			`select 1 from proposal where universe_id = '${universeId}' and kind = 'flag'
				and outcome = 'pending' and evidence ->> 'rule' = 'domain_range'`
		);
		expect(after).toHaveLength(0);
	});

	it('adds a link by hand with the checks of an accepted one', async () => {
		const person = await entry('character');
		const guild = await entry('faction');
		const ally = predicates.get('ally_of')!;

		await expect(
			changeLinks(db, {
				universeId,
				entityId: guild.id,
				add: { predicateId: predicates.get('parent_of')!, direction: 'from', otherId: person.id },
				userId
			})
		).rejects.toBeInstanceOf(LinkRefusedError);

		await changeLinks(db, {
			universeId,
			entityId: person.id,
			add: { predicateId: ally, direction: 'from', otherId: guild.id },
			userId
		});
		// A symmetric link said from the other end is the same link.
		await expect(
			changeLinks(db, {
				universeId,
				entityId: guild.id,
				add: { predicateId: ally, direction: 'from', otherId: person.id },
				userId
			})
		).rejects.toBeInstanceOf(LinkExistsError);
		expect((await relationsFor(db, guild.id)).map((row) => row.other.id)).toContain(person.id);
	});

	it('takes a read link out as a correction, and puts it back', async () => {
		const person = await entry('character');
		const town = await entry('place');
		const read = await readLink(person.id, 'located_in', town.id, `Born in ${town.name}.`);

		const change = await changeLinks(db, {
			universeId,
			entityId: town.id,
			remove: [read.id],
			userId
		});
		expect(change.removed).toEqual([read.id]);
		expect(await statusOf(read.id)).toBe('retracted');
		expect(
			await db.select().from(readingCorrection).where(eq(readingCorrection.entityId, person.id))
		).toHaveLength(1);

		await undoLinkChange(db, { universeId, entityId: town.id, ...change });
		expect(await statusOf(read.id)).toBe('active');
		expect(
			await db.select().from(readingCorrection).where(eq(readingCorrection.entityId, person.id))
		).toHaveLength(0);
	});

	it('does not put back a reading whose sentence has been rewritten', async () => {
		const person = await entry('character');
		const town = await entry('place');
		const read = await readLink(person.id, 'located_in', town.id, `Born in ${town.name}.`);
		const change = await changeLinks(db, {
			universeId,
			entityId: person.id,
			remove: [read.id],
			userId
		});
		await db.update(entity).set({ body: 'Born at sea.' }).where(eq(entity.id, person.id));

		await expect(
			undoLinkChange(db, { universeId, entityId: person.id, ...change })
		).rejects.toBeInstanceOf(LinkUndoError);
		expect(await statusOf(read.id)).toBe('retracted');
	});

	it('corrects a link in one step, and undoes both halves', async () => {
		const person = await entry('character');
		const town = await entry('place');
		const read = await readLink(person.id, 'located_in', town.id, `Born in ${town.name}.`);

		const change = await changeLinks(db, {
			universeId,
			entityId: person.id,
			remove: [read.id],
			add: { predicateId: predicates.get('owns')!, direction: 'from', otherId: town.id },
			userId
		});
		expect((await relationsFor(db, person.id)).map((row) => row.key)).toEqual(['owns']);

		await undoLinkChange(db, { universeId, entityId: person.id, ...change });
		expect((await relationsFor(db, person.id)).map((row) => row.key)).toEqual(['located_in']);
	});

	/** Corrects `claimId`, about `personId`, into another verb, and says whether the new link is the
	 * GM's alone. */
	async function corrected(personId: string, townId: string, claimId: string): Promise<boolean> {
		const change = await changeLinks(db, {
			universeId,
			entityId: personId,
			remove: [claimId],
			add: { predicateId: predicates.get('owns')!, direction: 'from', otherId: townId },
			userId
		});
		const [row] = await db.select().from(claim).where(eq(claim.id, change.added!));
		expect(change.onlyYou).toBe(row!.gmOnly);
		return row!.gmOnly!;
	}

	it('keeps to the GM the correction of a link that was "Only you"', async () => {
		const person = await entry('character');
		const town = await entry('place');
		const read = await readLink(person.id, 'located_in', town.id, `Born in ${town.name}.`);
		await setLinkMark(db, { universeId, entityId: person.id, claimIds: [read.id], onlyYou: true });

		expect(await corrected(person.id, town.id, read.id)).toBe(true);
	});

	it('keeps to the GM the correction of a link read from a secret passage', async () => {
		const person = await entry('character');
		const town = await entry('place');
		const body = `:::secret\nHides in ${town.name}.\n:::\n`;
		const read = await readLink(person.id, 'located_in', town.id, body);
		const start = body.indexOf('Hides');
		await db
			.update(claim)
			.set({ spanStart: start, spanEnd: body.indexOf('.') + 1 })
			.where(eq(claim.id, read.id));

		expect(await corrected(person.id, town.id, read.id)).toBe(true);
	});

	it('keeps to the GM the correction of a link read in a GM-only entry', async () => {
		const person = await entry('character');
		const town = await entry('place');
		const read = await readLink(person.id, 'located_in', town.id, `Sleeps in ${town.name}.`);
		await db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, person.id));

		expect(await corrected(person.id, town.id, read.id)).toBe(true);
	});

	it('leaves open the correction of an open link, and keeps a link added as "Only you"', async () => {
		const person = await entry('character');
		const town = await entry('place');
		const read = await readLink(person.id, 'located_in', town.id, `Lives in ${town.name}.`);
		expect(await corrected(person.id, town.id, read.id)).toBe(false);

		const guild = await entry('faction');
		const { added } = await changeLinks(db, {
			universeId,
			entityId: person.id,
			add: {
				predicateId: predicates.get('member_of')!,
				direction: 'from',
				otherId: guild.id,
				onlyYou: true
			},
			userId
		});
		const [row] = await db.select().from(claim).where(eq(claim.id, added!));
		expect(row!.gmOnly).toBe(true);
	});
});
