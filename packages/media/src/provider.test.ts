/**
 * The gateway provider against a local double of the gateway's image route: what a refusal, an
 * unavailable model and a slow answer do to the GM's credits.
 */
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { closeDb, eq, type Db } from '@canonry/db';
import { creditTransaction, universe, user } from '@canonry/db/schema';
import type { ResolvedModel } from '@canonry/ai';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ProviderLimiter } from './concurrency.js';
import {
	GatewayImageProvider,
	PictureRefusedError,
	PictureTimeoutError,
	tinyPngBytes,
	type GeneratedPicture
} from './provider.js';
import { openTestDb } from './test-db.js';

const model = (modelId: string): ResolvedModel => ({
	purpose: 'image',
	provider: modelId.split('/')[0]!,
	modelId,
	params: { pricePerImage: 0.01, currency: 'USD' }
});
const MUSE = model('meta/muse-image-2.0');
const SEEDREAM = model('bytedance/seedream-5.5');

type Answer = 'picture' | 'refusal' | 'gone' | 'silence';

describe('GatewayImageProvider (LOR-2265)', () => {
	let db: Db;
	let server: http.Server;
	let baseUrl: string;
	let userId: string;
	let universeId: string;
	let answers: Record<string, Answer>;
	let asked: string[];

	beforeAll(async () => {
		db = openTestDb();
		userId = `gateway-picture-${randomUUID()}`;
		await db.insert(user).values({ id: userId, name: 'G', email: `${userId}@example.test` });
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'G', slug: userId, kind: 'homebrew' })
			.returning();
		universeId = world!.id;

		server = http.createServer((request, response) => {
			const modelId = String(request.headers['ai-model-id']);
			asked.push(modelId);
			request.resume();
			const send = (status: number, body: unknown) => {
				response.writeHead(status, { 'content-type': 'application/json' });
				response.end(JSON.stringify(body));
			};
			const error = (status: number, type: string, message: string) =>
				send(status, { error: { type, message } });
			switch (answers[modelId]) {
				case 'picture':
					return send(200, { images: [Buffer.from(tinyPngBytes()).toString('base64')] });
				case 'refusal':
					// As the gateway answered a refused Muse request on 2027-01-01.
					return error(
						400,
						'internal_server_error',
						'The response was filtered due to the prompt triggering our content management policy.'
					);
				case 'gone':
					return error(404, 'model_not_found', 'Model not found');
				default:
					return undefined;
			}
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v3/ai`;
	});

	afterAll(async () => {
		server.closeAllConnections();
		server.close();
		await closeDb(db);
	});

	beforeEach(() => {
		asked = [];
		answers = {};
	});

	const spends = () =>
		db.select().from(creditTransaction).where(eq(creditTransaction.userId, userId));

	const ask = (
		timeoutMs = 10_000,
		keep: (picture: GeneratedPicture) => Promise<GeneratedPicture> = async (picture) => picture
	) =>
		new GatewayImageProvider({
			db,
			credentials: { apiKey: 'vck_test', baseUrl },
			limiter: new ProviderLimiter(),
			agent: 'media',
			timeoutMs
		}).generate(
			{
				prompt: 'an old innkeeper',
				model: MUSE,
				fallback: SEEDREAM,
				userId,
				universeId,
				operation: 'image.picture',
				aspectRatio: '3:4'
			},
			keep
		);

	it('says a refusal is a refusal, asks no other model and charges nothing', async () => {
		answers = { [MUSE.modelId]: 'refusal', [SEEDREAM.modelId]: 'picture' };
		const before = (await spends()).length;

		await expect(ask()).rejects.toBeInstanceOf(PictureRefusedError);

		expect(asked).toEqual([MUSE.modelId]);
		expect(await spends()).toHaveLength(before);
	});

	it('asks the fallback only when the gateway has no such model, and charges once', async () => {
		answers = { [MUSE.modelId]: 'gone', [SEEDREAM.modelId]: 'picture' };
		const before = (await spends()).length;

		const picture = await ask();

		expect(picture.model.modelId).toBe(SEEDREAM.modelId);
		expect(asked).toEqual([MUSE.modelId, SEEDREAM.modelId]);
		expect(await spends()).toHaveLength(before + 1);
	});

	it('charges nothing for a picture that could not be kept', async () => {
		answers = { [MUSE.modelId]: 'picture' };
		const before = (await spends()).length;

		await expect(
			ask(10_000, async () => {
				throw new Error('disk full');
			})
		).rejects.toThrow('disk full');

		expect(await spends()).toHaveLength(before);
	});

	it('gives up on a silent model and charges nothing', async () => {
		answers = { [MUSE.modelId]: 'silence' };
		const before = (await spends()).length;

		await expect(ask(100)).rejects.toBeInstanceOf(PictureTimeoutError);

		expect(await spends()).toHaveLength(before);
	});
});
