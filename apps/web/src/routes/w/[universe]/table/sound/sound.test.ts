/**
 * LOR-72: the button that makes a place's sound. What it charges (every new sound, and nothing
 * for one that fails or is reused), that a second press while one runs starts nothing, and
 * that with generation off no model is called. Only the two providers are stand-ins: the
 * holds, the charges and the rows are the real ones.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { and, availableCredits, closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	creditHold,
	entity,
	sessionContext,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user,
	userBilling,
	warmArtifact
} from '@canonry/db/schema';
import {
	ElevenLabsAudioProvider,
	FakeEmbeddingProvider,
	FilesystemMediaStorage,
	ProviderLimiter,
	tinyWavBytes
} from '@canonry/media';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { testDatabaseUrl } from '../../../../../test-database-url.js';
import { POST } from './+server.js';

process.env.DATABASE_URL ??= testDatabaseUrl();

/** What the two stand-ins were asked, and what they are told to do. */
const provider = vi.hoisted(() => ({
	scenes: [] as string[],
	made: [] as string[],
	fail: '',
	unsaved: '',
	stuck: '',
	gate: Promise.resolve() as Promise<void>,
	/** Sounds made on our own server: the model then answers in listed words. */
	local: false,
	storageRoot: ''
}));

vi.mock('#lib/server/copilot.ts', () => ({
	useDevMockModel: false,
	identityGateway: (model: unknown) => model,
	modelFactory: () =>
		new MockLanguageModelV4({
			doGenerate: async (options) => {
				provider.scenes.push(JSON.stringify(options.prompt));
				const layers = ['wind', 'a crackling fire', 'distant gulls'].map((prompt) => ({
					name: prompt,
					...(provider.local
						? { words: [...prompt.split(' '), 'Quillon', 'rain'], mood: 'calm' }
						: { prompt }),
					loopType: 'continuous',
					intervalMinSeconds: null,
					intervalMaxSeconds: null,
					volume: 0.5
				}));
				return {
					content: [{ type: 'text', text: JSON.stringify({ layers }) }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: {
						inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
						outputTokens: { total: 1, text: 1, reasoning: undefined }
					},
					warnings: []
				};
			}
		})
}));

// Imported inside the factory: a mock is hoisted above this file's own imports.
vi.mock('#lib/server/media.ts', async () => {
	const { db } = await import('#lib/server/db.ts');
	return {
		localSoundOn: () => provider.local,
		soundProviderName: () => 'elevenlabs',
		audioProvider: () =>
			new ElevenLabsAudioProvider({
				db: db(),
				elevenLabsApiToken: 'test',
				limiter: new ProviderLimiter(),
				agent: 'media',
				synthesize: async ({ prompt }) => {
					provider.made.push(prompt);
					await provider.gate;
					if (prompt === provider.stuck) await new Promise(() => {});
					if (prompt === provider.fail) throw new Error('refused');
					return {
						output: {
							bytes: tinyWavBytes(),
							mimeType: prompt === provider.unsaved ? 'audio/unsaved' : 'audio/wav'
						},
						providerCredits: 0
					};
				}
			}),
		mediaStorage: () => {
			const disk = new FilesystemMediaStorage(provider.storageRoot);
			return {
				read: (file: string) => disk.read(file),
				delete: (file: string) => disk.delete(file),
				save: (input: Parameters<typeof disk.save>[0]) => {
					if (input.mimeType === 'audio/unsaved') throw new Error('disk full');
					return disk.save(input);
				}
			};
		},
		similarityDeps: async () => ({ db: db(), model: 'test/trigram', vectorSize: 256 }),
		embeddingProviderFor: () => new FakeEmbeddingProvider(256)
	};
});

describe('POST .../table/sound', () => {
	let db: Db;
	const users: string[] = [];

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 3 });
		provider.storageRoot = await mkdtemp(path.join(tmpdir(), 'canonry-place-sound-'));
	});

	afterAll(async () => {
		for (const id of users) await db.delete(user).where(eq(user.id, id));
		await rm(provider.storageRoot, { recursive: true, force: true });
		await closeDb(db);
	});

	beforeEach(() => {
		Object.assign(provider, {
			scenes: [],
			made: [],
			fail: '',
			unsaved: '',
			stuck: '',
			gate: Promise.resolve(),
			local: false
		});
	});

	/** A GM with `credits` to spend, their world, and a table at a place. */
	async function table({ credits = 100, aiEnabled = true } = {}) {
		const userId = `lor-72-${randomUUID()}`;
		users.push(userId);
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		await availableCredits(db, userId);
		await db
			.update(userBilling)
			.set({ subscriptionCredits: 0, purchasedCredits: credits })
			.where(eq(userBilling.userId, userId));
		const [world] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Table',
				slug: `lor-72-${randomUUID()}`,
				kind: 'homebrew',
				aiEnabled
			})
			.returning();

		async function place(body = 'A harbour under the rain.') {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: world!.id,
					kindId: SHIPPED_ENTITY_KIND_ID.place,
					name: 'Harbor',
					slug: randomUUID(),
					body
				})
				.returning();
			await db
				.update(sessionContext)
				.set({ endedAt: new Date() })
				.where(eq(sessionContext.universeId, world!.id));
			await db.insert(sessionContext).values({ universeId: world!.id, placeEntityId: row!.id });
			return row!.id;
		}

		const press = (placeEntityId: string) =>
			POST({
				params: { universe: world!.slug },
				locals: { user: { id: userId }, locale: 'en' },
				request: new Request('http://canonry.test/sound', {
					method: 'POST',
					body: JSON.stringify({ placeEntityId })
				})
			} as unknown as Parameters<typeof POST>[0]);

		return {
			userId,
			universeId: world!.id,
			place,
			press: async (placeId: string) => (await press(placeId)).json(),
			balance: () => availableCredits(db, userId),
			stored: (placeId: string) =>
				db
					.select()
					.from(warmArtifact)
					.where(
						and(eq(warmArtifact.subjectEntityId, placeId), eq(warmArtifact.kind, 'ambient_pack'))
					)
		};
	}

	it('gives our own model no name: gaps to the reader, listed words to the generator', async () => {
		const gm = await table();
		const placeId = await gm.place('Quillon keeps the harbour under the rain.');
		await db.insert(entity).values({
			universeId: gm.universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.character,
			name: 'Quillon',
			slug: randomUUID()
		});
		provider.local = true;

		await gm.press(placeId);

		expect(provider.scenes.join()).toContain('… keeps the harbour');
		expect(provider.scenes.join()).not.toMatch(/Quillon keeps|Harbor\\n/);
		expect(provider.made).toEqual([
			'Ambient sound of wind, rain, calm mood, steady, continuous, wordless',
			'Ambient sound of crackling, fire, rain, calm mood, steady, continuous, wordless',
			'Ambient sound of distant, rain, calm mood, steady, continuous, wordless'
		]);
	});

	it('charges 12 credits for each new sound and leaves nothing held', async () => {
		const gm = await table();
		const placeId = await gm.place('A harbour.\n\n:::secret\nThe vault under the pier.\n:::');

		expect(await gm.press(placeId)).toEqual({ failed: 0 });

		expect(await gm.balance()).toBe(64);
		expect(await db.select().from(creditHold).where(eq(creditHold.userId, gm.userId))).toEqual([]);
		const [artifact] = await gm.stored(placeId);
		expect(artifact).toMatchObject({ credits: 36, payload: { description: 'Harbor' } });
		expect(provider.scenes.join()).not.toContain('vault');
		const [billing] = await db.select().from(userBilling).where(eq(userBilling.userId, gm.userId));
		expect(billing!.warmBudgetSpent).toBe(0);
	});

	it('keeps the sounds that were made when one fails, and does not charge that one', async () => {
		const gm = await table();
		const placeId = await gm.place();
		provider.fail = 'a crackling fire';

		expect(await gm.press(placeId)).toEqual({ failed: 1 });

		expect(await gm.balance()).toBe(76);
		const [artifact] = await gm.stored(placeId);
		expect(artifact!.payload).toMatchObject({
			layers: [{ prompt: 'wind' }, { prompt: 'distant gulls' }]
		});
		expect(await db.select().from(creditHold).where(eq(creditHold.userId, gm.userId))).toEqual([]);
	});

	it('reuses a sound already made for free, and never makes a place twice', async () => {
		const gm = await table();
		const first = await gm.place();
		await gm.press(first);

		await gm.press(first);
		const second = await gm.place();
		await gm.press(second);

		expect(provider.made).toHaveLength(3);
		expect(await gm.balance()).toBe(64);
		expect((await gm.stored(second))[0]).toMatchObject({ credits: 0 });
	});

	it('starts nothing for a second press while the first one runs', async () => {
		const gm = await table();
		const placeId = await gm.place();
		const { promise, resolve: open } = Promise.withResolvers<void>();
		provider.gate = promise;
		const first = gm.press(placeId);
		await vi.waitFor(() => expect(provider.made).toHaveLength(1));

		await expect(gm.press(placeId)).rejects.toMatchObject({ status: 409 });

		open();
		expect(await first).toEqual({ failed: 0 });
		expect(provider.made).toHaveLength(3);
		expect(await gm.balance()).toBe(64);
	});

	it('calls no model and charges nothing with generation off', async () => {
		const gm = await table({ aiEnabled: false });
		const placeId = await gm.place();

		await expect(gm.press(placeId)).rejects.toMatchObject({ status: 409 });

		expect(provider.scenes).toEqual([]);
		expect(provider.made).toEqual([]);
		expect(await gm.balance()).toBe(100);
	});

	it('makes nothing when the credits do not cover every sound', async () => {
		const gm = await table({ credits: 35 });
		const placeId = await gm.place();

		await expect(gm.press(placeId)).rejects.toMatchObject({ status: 402 });

		expect(provider.made).toEqual([]);
		expect(await gm.balance()).toBe(35);
	});

	it('does not charge a sound that was generated and could not be stored', async () => {
		const gm = await table();
		const placeId = await gm.place();
		provider.unsaved = 'wind';

		expect(await gm.press(placeId)).toEqual({ failed: 1 });

		expect(await gm.balance()).toBe(76);
	});

	it('has each sound in the pack as soon as it is charged, before the others are done', async () => {
		const gm = await table();
		const placeId = await gm.place();
		provider.stuck = 'distant gulls';

		// Never settles: the process stops while the third sound is being made.
		void gm.press(placeId);
		await vi.waitFor(() => expect(provider.made).toHaveLength(3));

		expect((await gm.stored(placeId))[0]).toMatchObject({
			credits: 24,
			payload: {
				layers: [{ prompt: 'wind' }, { prompt: 'a crackling fire' }],
				missing: [{ prompt: 'distant gulls' }]
			}
		});
	});

	it('makes only the missing sounds on the next press, without asking the model again', async () => {
		const gm = await table();
		const placeId = await gm.place();
		provider.fail = 'a crackling fire';
		await gm.press(placeId);
		Object.assign(provider, { fail: '', made: [], scenes: [] });

		expect(await gm.press(placeId)).toEqual({ failed: 0 });

		expect(provider.made).toEqual(['a crackling fire']);
		expect(provider.scenes).toEqual([]);
		expect(await gm.balance()).toBe(64);
		expect(await gm.stored(placeId)).toMatchObject([{ credits: 36, payload: { missing: [] } }]);
	});

	it('asks no model when not even one sound can be paid for', async () => {
		const gm = await table({ credits: 11 });
		const placeId = await gm.place();

		await expect(gm.press(placeId)).rejects.toMatchObject({ status: 402 });

		expect(provider.scenes).toEqual([]);
	});

	it('needs credits only for the sounds it has to make', async () => {
		const gm = await table({ credits: 48 });
		await gm.press(await gm.place());
		const second = await gm.place();

		expect(await gm.press(second)).toEqual({ failed: 0 });

		expect(provider.made).toHaveLength(3);
		expect(await gm.balance()).toBe(12);
	});
});
