/**
 * LOR-1695: the table's "+ NPC here" draws its draft on the key of the GM who tapped, spends
 * neither their credits nor the warm line, and a key that fails says so on the scaffold it leaves.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { ownKeyModel, resolveModel, storeByoKey } from '@canonry/ai';
import { closeDb, createDb, getBalance, type Db } from '@canonry/db';
import { entity, modelConfig, SHIPPED_ENTITY_KIND_ID, universe, user } from '@canonry/db/schema';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fireNpcHere } from './quick-actions.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

const OWN = 'sk-own-table-0123456789';

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

describe('the NPC quick action on the GM\u2019s own key', () => {
	let db: Db;

	beforeAll(async () => {
		process.env.BYO_KEY_ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
		process.env.BYO_TEXT_KEYS = 'on';
		db = createDb(DATABASE_URL, { max: 1 });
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

	it('drafts on it for free, and says so when it fails', async () => {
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
		await storeByoKey(db, gm!.id, (await resolveModel(db, 'cheap')).provider, OWN);
		const before = await getBalance(db, gm!.id);

		const carried: (string | undefined)[] = [];
		let credential = 'byok';
		const fake = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-cheap',
			doGenerate: async (options) => {
				const sent = options.providerOptions?.gateway as
					{ byok?: Record<string, { apiKey: string }[]> } | undefined;
				carried.push(Object.values(sent?.byok ?? {})[0]?.[0]?.apiKey);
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
					warnings: [],
					providerMetadata: {
						gateway: {
							routing: {
								modelAttempts: [
									{ providerAttempts: [{ success: true, credentialType: credential }] }
								]
							}
						}
					}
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
				modelFactory: (resolved) => ownKeyModel(fake, resolved.provider),
				gateway: (model) => model
			});

		expect((await tap()).drafted).toBe('model');
		expect(carried).toEqual([OWN]);
		const after = await getBalance(db, gm!.id);
		expect([after.totalCredits, after.warmBudgetRemaining]).toEqual([
			before.totalCredits,
			before.warmBudgetRemaining
		]);

		credential = 'system';
		const failed = await tap();
		expect(failed.drafted).toBe('scaffold');
		expect(failed.unavailableReason).toContain('key was not accepted');
		expect(failed.unavailableReason).not.toContain(OWN);
	});
});
