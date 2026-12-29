/**
 * LOR-1583: a caller outside the GM side reads what was last revealed. A test that compares words
 * cannot say a query never reads a column, so this one takes the right away: the tools run as a
 * Postgres role that may not select an entry's live name, text, aliases or kind, the kind
 * catalogue, a claim, a revision or a predicate.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	eq,
	revealClaimLive,
	revealEntityLive,
	setLinkMark,
	sql,
	type Db
} from '@canonry/db';
import { SHIPPED_ENTITY_KIND_ID, claim, entity, relationType } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toAiSdkTools } from './adapters/ai-sdk.js';
import { READ_TOOLS } from './registry.js';
import { TEST_DATABASE_URL, openTestDb } from './test-db.js';
import { contextFor, seedWorld, unique, type World } from './test-fixtures.js';

const ROLE = `canonry_table_reader_${randomUUID().slice(0, 8)}`;

describe('the table reads no live entry (LOR-1583)', () => {
	let admin: Db;
	let table: Db;
	let world: World;
	let cellar: string;
	let stairId: string;

	beforeAll(async () => {
		admin = openTestDb();
		world = await seedWorld(admin);
		const make = async (name: string, body: string) => {
			const [row] = await admin
				.insert(entity)
				.values({
					universeId: world.universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.place,
					name,
					slug: unique('e'),
					body
				})
				.returning();
			return row!.id;
		};
		cellar = await make('The Salt Cellar', 'Below.');
		stairId = await make('The Stair', 'The stair goes down to [[The Salt Cellar]].');
		await revealEntityLive(admin, { universeId: world.universeId, entityId: stairId });
		await admin.update(entity).set({ name: 'The Smuggling Vault' }).where(eq(entity.id, cellar));

		for (const statement of [
			`create role "${ROLE}" nologin`,
			`grant usage on schema public to "${ROLE}"`,
			`grant select on all tables in schema public to "${ROLE}"`,
			`revoke select on entity, entity_kind, entity_kind_label, claim, revision, relation_type, relation_type_label from "${ROLE}"`
		]) {
			await admin.execute(sql.raw(statement));
		}
		const columns = await admin.execute<{ name: string }>(
			sql`select column_name as name from information_schema.columns
				where table_schema = 'public' and table_name = 'entity'
				and column_name not in ('name', 'body', 'aliases', 'cover_asset_id', 'kind_id', 'language')`
		);
		await admin.execute(
			sql.raw(
				`grant select (${columns.map((column) => `"${column.name}"`).join(', ')}) on entity to "${ROLE}"`
			)
		);
		// One connection, so the role set here is the role every read below runs as.
		table = createDb(TEST_DATABASE_URL, { max: 1 });
		await table.execute(sql.raw(`set role "${ROLE}"`));
	});

	afterAll(async () => {
		await closeDb(table);
		await admin.execute(sql.raw(`drop owned by "${ROLE}"`));
		await admin.execute(sql.raw(`drop role "${ROLE}"`));
		await closeDb(admin);
	});

	async function call(name: string, input: unknown): Promise<any> {
		const tool = toAiSdkTools(READ_TOOLS, { ...contextFor(world, 'viewer'), db: table })[name];
		return (tool!.execute as (i: unknown, o: unknown) => Promise<unknown>)(input, {
			toolCallId: 't',
			messages: []
		});
	}

	// LOR-1895: "Only you" set after the reveal reaches the table's reads at once.
	it('does not say a link the GM keeps with entity_claims', async () => {
		const [partOf] = await admin
			.select({ id: relationType.id })
			.from(relationType)
			.where(eq(relationType.key, 'part_of'));
		const [link] = await admin
			.insert(claim)
			.values({
				universeId: world.universeId,
				predicateId: partOf!.id,
				subjectEntityId: stairId,
				objectEntityId: cellar,
				sourceKind: 'gm',
				authorKind: 'human'
			})
			.returning();
		await revealClaimLive(admin, { universeId: world.universeId, claimId: link!.id });
		const links = async () =>
			((await call('entity_claims', { entry: stairId })) as { claims: unknown[] }).claims;
		expect(await links()).toHaveLength(1);

		await setLinkMark(admin, {
			universeId: world.universeId,
			entityId: stairId,
			claimIds: [link!.id],
			onlyYou: true
		});

		expect(await links()).toEqual([]);
	});

	it('reads a discovered entry and a named gap with get_entry', async () => {
		const found = await call('get_entry', { entry: world.e.aldric });
		expect(found).toMatchObject({ status: 'full', entry: { name: 'Aldric Vane' } });
		expect(await call('get_entry', { entry: cellar })).toMatchObject({
			status: 'gap',
			entry: { name: 'The Salt Cellar', kind: 'place' }
		});
	});

	// B1100: a session something was learned in is named, and its note stays with the GM.
	it('names a session nobody revealed without a word of its note', async () => {
		const [session] = await admin
			.insert(entity)
			.values({
				universeId: world.universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.session,
				name: 'The Long Night',
				slug: unique('e'),
				body: 'The harbourmaster turns out to be a smuggler.'
			})
			.returning();
		await revealEntityLive(admin, {
			universeId: world.universeId,
			entityId: stairId,
			sessionEntityId: session!.id
		});

		const found = await call('get_entry', { entry: session!.id });
		expect(found).toMatchObject({ status: 'gap', entry: { name: 'The Long Night' } });
		const searched = await call('search_canon', { query: 'Is the harbourmaster a smuggler?' });
		expect(JSON.stringify([found, searched])).not.toContain('turns out');
	});

	it('searches only what was revealed with search_canon', async () => {
		const result = await call('search_canon', {
			query: 'Why was Aldric Vane dismissed from the Harbour Watch?'
		});
		expect(result.results[0]).toMatchObject({ entry: { id: world.e.aldric } });
	});
});
