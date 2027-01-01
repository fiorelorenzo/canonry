/**
 * LOR-2263: the entry page's own actions on an entry's name, kind and links, and what the page
 * says about where the entry is named.
 */
import { randomUUID } from 'node:crypto';
import { and, closeDb, createDb, eq, isNull, type Db } from '@canonry/db';
import {
	claim,
	entity,
	relationType,
	revealedEntry,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions, load } from './+page.server.js';
import { GET } from './links/+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

type Loaded = {
	entity: { name: string; type: string };
	citedIn: { name: string; slug: string }[];
	mentionTargets: { name: string; slug: string }[];
	relations: { claimIds: string[]; other: { name: string } }[];
};

describe('changing an entry from its page (LOR-2263)', () => {
	let db: Db;
	let locals: App.Locals;
	let userId: string;
	let universeId: string;
	let universeSlug: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		userId = `identity-${randomUUID()}`;
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		locals = { user: { id: userId }, locale: 'en' } as App.Locals;
		universeSlug = `identity-${randomUUID().slice(0, 8)}`;
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Identity', slug: universeSlug, kind: 'homebrew' })
			.returning();
		universeId = world!.id;
		await db.insert(universeMember).values({ universeId, userId, role: 'owner' });
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	const make = async (
		name: string,
		kind: keyof typeof SHIPPED_ENTITY_KIND_ID,
		body = ''
	): Promise<{ id: string; slug: string }> => {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID[kind],
				name,
				slug: `${name.toLowerCase().replaceAll(' ', '-')}-${randomUUID().slice(0, 6)}`,
				body
			})
			.returning();
		return row!;
	};

	const post = async (
		action: keyof typeof actions,
		slug: string,
		fields: [string, string][]
	): Promise<never> => {
		const body = new FormData();
		for (const [name, value] of fields) body.append(name, value);
		return (await actions[action]!({
			request: new Request('http://localhost/x', { method: 'POST', body }),
			params: { universe: universeSlug, slug },
			locals
		} as Parameters<NonNullable<typeof actions.rename>>[0])) as never;
	};

	const page = async (slug: string): Promise<Loaded> =>
		(await load({
			params: { universe: universeSlug, slug },
			locals
		} as Parameters<typeof load>[0])) as unknown as Loaded;

	it('renames at the same address, refusing another entry’s name, and players keep what they read', async () => {
		const inn = await make('Gilded Rat', 'place', 'An inn.');
		const other = await make('Silver Rat', 'place');
		await db.insert(revealedEntry).values({
			entityId: inn.id,
			universeId,
			name: 'Gilded Rat',
			aliases: [],
			kindKey: 'place',
			rootKindKey: 'place',
			kindTranslations: {},
			body: 'An inn.',
			links: [],
			imageIds: []
		});

		const taken = await post('rename', inn.slug, [['name', ' silver  rat ']]);
		expect(taken).toMatchObject({ status: 409, data: { existing: { slug: other.slug } } });

		await post('rename', inn.slug, [['name', 'Black Rat']]);
		expect((await page(inn.slug)).entity.name).toBe('Black Rat');
		const [copy] = await db.select().from(revealedEntry).where(eq(revealedEntry.entityId, inn.id));
		expect(copy!.name).toBe('Gilded Rat');
	});

	it('says which entries still write a name that was dropped', async () => {
		const keeper = await make('Mother Sennah', 'character');
		const guest = await make('Aldric Vane', 'character', 'He owes [[Mother Sennah]] a hand.');
		await post('rename', keeper.slug, [['name', 'Sennah the Surgeon']]);
		expect((await page(keeper.slug)).citedIn.map((each) => each.slug)).toContain(guest.slug);

		const dropped = await post('forgetName', keeper.slug, [['name', 'Mother Sennah']]);

		expect(dropped).toMatchObject({ writers: [{ slug: guest.slug }] });
		expect((await page(keeper.slug)).citedIn).toEqual([]);
	});

	it('links a name an earlier text wrote before the entry existed', async () => {
		const night = await make('Session Recap', 'event', 'The Widow Serpieri paid in silver.');
		const widow = await make('Widow Serpieri', 'character');

		expect((await page(night.slug)).mentionTargets.map((each) => each.slug)).toContain(widow.slug);
		expect((await page(widow.slug)).citedIn.map((each) => each.slug)).toEqual([night.slug]);
		const [row] = await db.select().from(entity).where(eq(entity.id, night.id));
		expect(row!.body).toBe('The Widow Serpieri paid in silver.');
	});

	it('answers what a kind would leave unadmitted before changing it', async () => {
		const person = await make('Tessaly', 'character');
		const guild = await make('Ashen Ledger', 'faction');
		const [memberOf] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, 'member_of'), isNull(relationType.universeId)));
		const added = (await post('changeLinks', person.slug, [
			['verb', `${memberOf!.id}:from`],
			['other', guild.slug]
		])) as unknown as { links: { added: string } };

		const asked = await post('setKind', person.slug, [['kind', 'place']]);
		expect(asked).toMatchObject({
			status: 409,
			data: { misfits: [{ claimId: added.links.added, other: 'Ashen Ledger' }] }
		});
		expect((await page(person.slug)).entity.type).toBe('character');

		await post('setKind', person.slug, [
			['kind', 'place'],
			['confirm', added.links.added]
		]);
		expect((await page(person.slug)).entity.type).toBe('place');
	});

	it('shows an added link on both entries, and takes it out and back', async () => {
		const person = await make('Petronel', 'character');
		const town = await make('Cairnmouth', 'place');
		const [locatedIn] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, 'located_in'), isNull(relationType.universeId)));
		const added = (await post('changeLinks', town.slug, [
			['verb', `${locatedIn!.id}:to`],
			['other', person.slug]
		])) as unknown as { links: { added: string; removed: string[] } };
		expect((await page(person.slug)).relations.map((row) => row.other.name)).toEqual([
			'Cairnmouth'
		]);
		expect((await page(town.slug)).relations.map((row) => row.other.name)).toEqual(['Petronel']);

		await post('changeLinks', town.slug, [['claimId', added.links.added]]);
		expect((await page(person.slug)).relations).toEqual([]);

		await post('undoLinks', town.slug, [['removed', added.links.added]]);
		const [row] = await db.select().from(claim).where(eq(claim.id, added.links.added));
		expect(row).toMatchObject({ status: 'active', sourceKind: 'gm', authorKind: 'human' });
	});

	it('says a two-way link once, though the rules also derive it from the other end', async () => {
		const first = await make('Odo', 'faction');
		const second = await make('Brine Guild', 'faction');
		const [allyOf] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, 'ally_of'), isNull(relationType.universeId)));
		await post('changeLinks', first.slug, [
			['verb', `${allyOf!.id}:from`],
			['other', second.slug]
		]);

		const derived = await db
			.select()
			.from(claim)
			.where(and(eq(claim.subjectEntityId, second.id), eq(claim.sourceKind, 'derived')));
		expect(derived).toHaveLength(1);
		for (const slug of [first.slug, second.slug])
			expect((await page(slug)).relations).toHaveLength(1);
	});

	const otherNames = async (id: string): Promise<string[]> => {
		const [row] = await db.select().from(entity).where(eq(entity.id, id));
		return row!.aliases.map((alias) => alias.text);
	};

	it('undoes a dropped old name without undoing the rename, over the names as they are', async () => {
		const bard = await make('Lisle', 'character');
		await post('rename', bard.slug, [['name', 'Lisle the Grey']]);
		const dropped = (await post('forgetName', bard.slug, [['name', 'Lisle']])) as unknown as {
			dropped: unknown;
		};
		await post('setAliases', bard.slug, [
			['aliases', JSON.stringify([{ text: 'the singer', language: 'en' }])]
		]);

		await post('restoreName', bard.slug, [['aliases', JSON.stringify(dropped.dropped)]]);

		expect((await page(bard.slug)).entity.name).toBe('Lisle the Grey');
		expect(await otherNames(bard.id)).toEqual(['Lisle', 'the singer']);
	});

	it('does not undo a kind change once the entry has changed since', async () => {
		const tower = await make('Old Tower', 'place');
		const changed = (await post('setKind', tower.slug, [['kind', 'faction']])) as unknown as {
			stamp: string;
		};
		await post('rename', tower.slug, [['name', 'New Tower']]);

		const undone = await post('setKind', tower.slug, [
			['kind', 'place'],
			['confirm', 'all'],
			['after', changed.stamp]
		]);

		expect(undone).toMatchObject({ status: 409 });
		expect((await page(tower.slug)).entity.type).toBe('faction');
	});

	it('tells the correction form when the link it corrects is hidden from players', async () => {
		const person = await make('Wendel', 'character');
		const town = await make('Saltmarsh', 'place');
		const [locatedIn] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, 'located_in'), isNull(relationType.universeId)));
		const { links: made } = (await post('changeLinks', person.slug, [
			['verb', `${locatedIn!.id}:from`],
			['other', town.slug]
		])) as unknown as { links: { added: string } };
		const asked = async (): Promise<{ hidden: boolean; targets: { slug: string }[] }> => {
			const response = await GET({
				params: { universe: universeSlug, slug: person.slug },
				locals,
				url: new URL(`http://localhost/x?claim=${made.added}`)
			} as Parameters<typeof GET>[0]);
			return (await response.json()) as { hidden: boolean; targets: { slug: string }[] };
		};

		expect(await asked()).toMatchObject({ hidden: false });
		await db.update(claim).set({ gmOnly: true }).where(eq(claim.id, made.added));
		expect((await asked()).hidden).toBe(true);
		expect((await asked()).targets.map((each) => each.slug)).toContain(town.slug);
	});
});
