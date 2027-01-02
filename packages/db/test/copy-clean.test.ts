/** LOR-2291: a player's copy is stored with nothing hidden in it, whatever the entry holds. */
import { asSecretBlock } from '@canonry/lang';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	hideFromPlayers,
	revealChosen,
	revealEntityLive,
	revealOffer,
	saveEntityBody,
	type Db
} from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { revealedEntry } from '../src/schema/players.js';
import { insertHomebrewUniverse, insertUser, testDb, unique } from './helpers.js';

/** A seeded generator, so a text that fails is the same text again. */
function random(seed: number) {
	let state = seed;
	const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
	return {
		below: (n: number) => Math.floor(next() * n),
		pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!
	};
}

/** A text mixing open prose with every way of hiding. Each hidden sentence says `zzhidden`. */
function text(seed: number): string {
	const { below, pick } = random(seed);
	let n = 0;
	const open = () => `${pick(['The inn', 'Sennah', 'A ledger', 'The tide'])} keeps word ${n++}.`;
	const hidden = () => `The zzhidden${n++} is buried.`;
	const blocks = [
		() => open(),
		() => `${open()} ${open()}`,
		() => `## ${pick(['Habits', 'The house'])} ${n++}\n\n${open()}`,
		() => `- ${open()}\n- ${open()}`,
		() => `> ${open()}`,
		() => asSecretBlock(hidden()),
		() => `:::gmnote\n${hidden()}\n\n${hidden()}\n:::`,
		() => `  :::secret  \n- ${hidden()}\n:::`,
		() => `Segreto: ${hidden()}`,
		() => `${open()}\nGM only: ${hidden()}`,
		() => `- SECRET - ${hidden()}\n- ${open()}`,
		() => `Secrets:\n- ${hidden()}\n- ${hidden()}`,
		() => `## Secrets\n\n${hidden()}\n\n${hidden()}`
	];
	const body = Array.from({ length: 2 + below(6) }, () => pick(blocks)()).join('\n\n');
	// An unclosed block hides to the end.
	return below(5) === 0 ? `${body}\n\n:::secret\n${hidden()}` : body;
}

describe('what a copy holds (LOR-2291)', () => {
	let db: Db;
	let userId: string;

	beforeAll(async () => {
		db = testDb();
		userId = await insertUser(db);
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function entry(universeId: string, body: string) {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Sennah',
				slug: unique('e'),
				body
			})
			.returning();
		return row!;
	}

	const stored = async (entityId: string) =>
		(
			await db
				.select({ body: revealedEntry.body })
				.from(revealedEntry)
				.where(eq(revealedEntry.entityId, entityId))
		)[0]?.body;

	const save = (universeId: string, entityId: string, body: string) =>
		saveEntityBody(db, {
			universeId,
			entityId,
			entityName: 'Sennah',
			entityAliases: [],
			authorUserId: userId,
			body,
			current: { language: 'en', languageSource: 'gm' }
		});

	it('holds nothing hidden through reveals in part and whole, saves and hiding', async () => {
		const u = await insertHomebrewUniverse(db);
		for (let seed = 1; seed <= 60; seed++) {
			const row = await entry(u.id, text(seed));
			const { below } = random(seed * 7);
			const clean = async (step: string) =>
				expect((await stored(row.id)) ?? '', `seed ${seed}, ${step}\n${row.body}`).not.toMatch(
					/zzhidden|:::(secret|gmnote)/
				);

			const offer = (await revealOffer(db, u.id, row.id))!;
			const keys = offer.parts.flatMap((part) =>
				part.kind === 'sentence' && part.fence === null && below(2) ? [part.key] : []
			);
			await revealChosen(db, {
				universeId: u.id,
				entityId: row.id,
				sessionEntityId: null,
				sentences: keys,
				headings: [],
				claimIds: []
			});
			await clean('in part');
			await revealEntityLive(db, { universeId: u.id, entityId: row.id });
			await clean('whole');
			await save(u.id, row.id, `${row.body}\n\nIt rains.\n\n${text(seed + 1000)}`);
			await clean('after a save');
			await revealChosen(db, {
				universeId: u.id,
				entityId: row.id,
				sessionEntityId: null,
				sentences: ['it rains.'],
				headings: [],
				claimIds: []
			});
			await clean('revealed again');
			if (keys[0]) {
				await hideFromPlayers(db, {
					universeId: u.id,
					entityId: row.id,
					thing: { kind: 'sentence', key: keys[0] }
				});
				await clean('one hidden');
			}
		}
	});

	it('is refused by the database with a hidden block in it', async () => {
		const u = await insertHomebrewUniverse(db);
		const row = await entry(u.id, 'Sennah keeps the inn.');
		await revealEntityLive(db, { universeId: u.id, entityId: row.id });
		for (const body of [
			asSecretBlock('She lies.'),
			'Open.\n\n:::gmnote\nA note.\n:::',
			'  :::secret \r\nunclosed'
		]) {
			await expect(
				db.update(revealedEntry).set({ body }).where(eq(revealedEntry.entityId, row.id))
			).rejects.toThrow();
		}
		expect(await stored(row.id)).toBe('Sennah keeps the inn.');
	});

	it('still takes out a sentence fenced since, knowing what was hidden before', async () => {
		const u = await insertHomebrewUniverse(db);
		const old = asSecretBlock('The captain owes the house money.');
		const row = await entry(u.id, `Sennah keeps the inn. The captain drinks here.\n\n${old}`);
		await revealEntityLive(db, { universeId: u.id, entityId: row.id });
		// Reworded beside a secret that was there all along: an ordinary edit, which waits.
		await save(u.id, row.id, `Sennah keeps the inn. The captain drinks elsewhere.\n\n${old}`);
		expect(await stored(row.id)).toBe('Sennah keeps the inn. The captain drinks here.');
		await save(
			u.id,
			row.id,
			`Sennah keeps the inn.\n\n${old}\n\n${asSecretBlock('The captain drinks here.')}`
		);
		expect(await stored(row.id)).toBe('Sennah keeps the inn.');
	});
});
