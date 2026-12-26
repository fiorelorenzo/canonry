/**
 * LOR-1985, LOR-2014: "+ NPC here" pressed twice at once on a balance that covers one draft calls
 * the model once and charges the balance once, never the preparation line. The other tap leaves
 * the scaffold, which costs nothing.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, getBalance, type Db } from '@canonry/db';
import {
	creditHold,
	entity,
	modelConfig,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user,
	userBilling
} from '@canonry/db/schema';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fireNpcHere } from './quick-actions.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

describe('the NPC quick action on a nearly spent balance', () => {
	let db: Db;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 4 });
		try {
			await db.insert(modelConfig).values({
				purpose: 'cheap',
				provider: 'test-provider',
				modelId: unique('test-cheap'),
				active: true,
				params: {}
			});
		} catch {
			// Another suite already provided one.
		}
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('drafts and charges one of two taps made at once', async () => {
		const [gm] = await db
			.insert(user)
			.values({ id: unique('gm'), name: 'GM', email: `${unique('gm')}@canonry.invalid` })
			.returning();
		const [world] = await db
			.insert(universe)
			.values({ name: 'Valdoria', slug: unique('v'), ownerUserId: gm!.id, kind: 'homebrew' })
			.returning();
		const [inn] = await db
			.insert(entity)
			.values({
				universeId: world!.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'The Gilded Rat',
				slug: unique('rat'),
				body: 'An inn.'
			})
			.returning();
		const before = await getBalance(db, gm!.id);
		// One draft's worth of credits, and a preparation line with nothing left in it.
		await db
			.update(userBilling)
			.set({ subscriptionCredits: 1, purchasedCredits: 0, warmBudgetSpent: 50 })
			.where(eq(userBilling.userId, gm!.id));

		let calls = 0;
		const fake = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-cheap',
			doGenerate: async () => {
				calls += 1;
				await new Promise((resolve) => setTimeout(resolve, 100));
				return {
					content: [
						{
							type: 'text',
							text: JSON.stringify({ name: 'Wim', aliases: [], body: 'A barkeep.' })
						}
					],
					finishReason: { unified: 'stop', raw: undefined },
					usage: {
						inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
						outputTokens: { total: 1, text: 1, reasoning: undefined }
					},
					warnings: []
				};
			}
		});
		const tap = () =>
			fireNpcHere({
				db,
				universeId: world!.id,
				userId: gm!.id,
				placeEntityId: inn!.id,
				placeName: inn!.name,
				placeLanguage: 'en',
				placeBody: inn!.body,
				locale: 'en',
				sessionEntityId: null,
				aiEnabled: true,
				modelFactory: () => fake,
				gateway: (model) => model
			});

		const taps = await Promise.all([tap(), tap()]);

		expect(taps.map((result) => result.drafted).toSorted()).toEqual(['model', 'scaffold']);
		expect(calls).toBe(1);
		const after = await getBalance(db, gm!.id);
		expect(before.totalCredits).toBeGreaterThan(0);
		expect([after.totalCredits, after.warmBudgetSpent]).toEqual([0, 50]);
		expect(await db.select().from(creditHold).where(eq(creditHold.userId, gm!.id))).toEqual([]);
	});
});
