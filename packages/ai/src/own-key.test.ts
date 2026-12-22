/**
 * LOR-1695: what goes over the wire on a user's own key and what comes back. The real
 * `createLanguageModel` and Replicate transport against a local HTTP double that counts requests
 * and answers as the gateway does, naming which credential served each attempt.
 */
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import { closeDb, getBalance, listByoKeys, type Db } from '@canonry/db';
import { modelCall, operationPrice, user } from '@canonry/db/schema';
import { generateText, streamText } from 'ai';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { storeByoKey } from './byo-key.js';
import { createLanguageModel } from './composition.js';
import type { ResolvedModel } from './models.js';
import { OwnKeyError } from './own-key.js';
import { withQuota } from './quota.js';
import { generateImage } from './replicate.js';
import { openTestDb } from './test-db.js';

const OPERATION = 'canonry-ai-test-own-key';
const USER = 'test-user-own-key';
const OTHER = 'test-user-own-key-none';
const KEY = 'sk-own-0123456789-secret';

const MODEL: ResolvedModel = {
	purpose: 'cheap',
	provider: 'openai',
	modelId: 'gpt-test',
	params: {}
};

/** How the gateway double answers: on the user's credential, on ours, or with a refusal. */
type Mode = 'byok' | 'system' | 401;

describe('a call on the user’s own key', () => {
	let db: Db;
	let server: http.Server;
	let baseUrl: string;
	let mode: Mode = 'byok';
	/** Every request's sent byok key (or Replicate bearer token), or null. */
	let sent: (string | null)[] = [];

	const routing = (credentialType: string) => ({
		gateway: {
			routing: {
				modelAttempts: [{ providerAttempts: [{ success: true, credentialType }] }]
			}
		}
	});
	const usage = {
		inputTokens: { total: 1, noCache: 1 },
		outputTokens: { total: 1, text: 1 }
	};

	beforeAll(async () => {
		process.env.BYO_KEY_ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
		db = openTestDb();
		await db
			.insert(user)
			.values(
				[USER, OTHER].map((id) => ({
					id,
					name: 'Own Key',
					email: `${id}@canonry.invalid`,
					emailVerified: true
				}))
			)
			.onConflictDoNothing();
		await db
			.insert(operationPrice)
			.values({ operation: OPERATION, label: 'Own key test', credits: 2, kind: 'generation' })
			.onConflictDoNothing();

		server = http.createServer((req, res) => {
			let body = '';
			req.on('data', (chunk) => (body += chunk));
			req.on('end', () => {
				if (req.url?.startsWith('/replicate')) {
					sent.push(req.headers.authorization?.replace('Bearer ', '') ?? null);
					if (mode === 401) {
						res.writeHead(401).end('{"detail":"Unauthenticated"}');
						return;
					}
					res.writeHead(201, { 'content-type': 'application/json' });
					res.end(JSON.stringify({ id: 'p1', status: 'succeeded', output: 'x' }));
					return;
				}
				const options = JSON.parse(body) as {
					providerOptions?: { gateway?: { byok?: { openai?: { apiKey: string }[] } } };
				};
				const key = options.providerOptions?.gateway?.byok?.openai?.[0]?.apiKey ?? null;
				sent.push(key);
				if (mode === 401) {
					// A provider refusal that quotes the key back, as some do.
					res.writeHead(401, { 'content-type': 'application/json' });
					res.end(JSON.stringify({ error: { message: `Incorrect API key: ${key}` } }));
					return;
				}
				const metadata = routing(key === null ? 'system' : mode);
				if (req.headers['ai-language-model-streaming'] === 'true') {
					res.writeHead(200, { 'content-type': 'text/event-stream' });
					for (const part of [
						{ type: 'stream-start', warnings: [] },
						{ type: 'text-start', id: '1' },
						{ type: 'text-delta', id: '1', delta: 'hello' },
						{ type: 'text-end', id: '1' },
						{
							type: 'finish',
							finishReason: { unified: 'stop' },
							usage,
							providerMetadata: metadata
						}
					]) {
						res.write(`data: ${JSON.stringify(part)}\n\n`);
					}
					res.end();
					return;
				}
				res.writeHead(200, { 'content-type': 'application/json' });
				res.end(
					JSON.stringify({
						content: [{ type: 'text', text: 'hello' }],
						finishReason: { unified: 'stop' },
						usage,
						providerMetadata: metadata
					})
				);
			});
		});
		server.listen(0, '127.0.0.1');
		await once(server, 'listening');
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	afterAll(async () => {
		server.close();
		await closeDb(db);
	});

	beforeEach(async () => {
		mode = 'byok';
		sent = [];
		await storeByoKey(db, USER, 'openai', KEY);
		await storeByoKey(db, USER, 'replicate', KEY);
	});

	const model = () =>
		createLanguageModel(MODEL.provider, MODEL.modelId, { apiKey: 'vck_platform', baseUrl });

	const ask = (userId: string) =>
		withQuota(
			db,
			MODEL,
			{ userId, universeId: null, agent: 'propagate', operation: OPERATION },
			() => generateText({ model: model(), prompt: 'hi' }),
			{ extractUsage: () => ({ inputTokens: 1 }) }
		);

	const failedStatus = async (provider: string) => {
		const row = (await listByoKeys(db, USER)).find((key) => key.provider === provider)!;
		return row.failedAt === null ? 'working' : row.failedStatus;
	};

	it('sends the key, charges nothing, and keeps it out of the result', async () => {
		const before = await getBalance(db, USER);
		const result = await ask(USER);

		expect(sent).toEqual([KEY]);
		expect(result.text).toBe('hello');
		expect(inspect(result, { depth: 20 })).not.toContain(KEY);
		expect((await getBalance(db, USER)).totalCredits).toBe(before.totalCredits);
		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, USER));
		expect(rows.every((row) => Number(row.credits) === 0)).toBe(true);
	});

	it('sends no key for a user who saved none', async () => {
		await ask(OTHER);
		expect(sent).toEqual([null]);
	});

	it('fails rather than take an answer served on our credentials', async () => {
		mode = 'system';
		const before = await getBalance(db, USER);

		const error = await ask(USER).then(
			() => null,
			(err: unknown) => err
		);

		expect(error).toBeInstanceOf(OwnKeyError);
		expect((error as OwnKeyError).status).toBeNull();
		expect((await getBalance(db, USER)).totalCredits).toBe(before.totalCredits);
		expect(await failedStatus('openai')).toBeNull();
	});

	it('names the provider and status of a refusal and nothing else', async () => {
		mode = 401;

		const error = await ask(USER).then(
			() => null,
			(err: unknown) => err
		);

		expect(error).toBeInstanceOf(OwnKeyError);
		expect((error as OwnKeyError).status).toBe(401);
		expect(inspect(error, { depth: 20, showHidden: true })).not.toContain(KEY);
		expect(await failedStatus('openai')).toBe(401);
		expect(sent).toEqual([KEY]);

		// The next call that works clears the failure.
		mode = 'byok';
		await ask(USER);
		expect(await failedStatus('openai')).toBe('working');
	});

	it('says so in a stream served on our credentials', async () => {
		mode = 'system';
		const errors: unknown[] = [];

		await withQuota(
			db,
			MODEL,
			{ userId: USER, universeId: null, agent: 'loremaster', operation: OPERATION },
			async () => {
				const stream = streamText({ model: model(), prompt: 'hi', onError: () => {} });
				for await (const part of stream.fullStream) {
					if (part.type === 'error') errors.push(part.error);
				}
			},
			{ extractUsage: () => ({}) }
		);

		expect(errors).toHaveLength(1);
		expect(errors[0]).toBeInstanceOf(OwnKeyError);
		expect(await failedStatus('openai')).toBeNull();
	});

	const image = (userId: string) =>
		generateImage({
			db,
			model: {
				purpose: 'image',
				provider: 'replicate',
				modelId: 'test/model',
				params: { pricePerImage: 0.03, currency: 'EUR', creditsPerEur: 100 }
			},
			replicateApiToken: 'r8_platform',
			input: { prompt: 'x' },
			userId,
			universeId: null,
			agent: 'media',
			operation: OPERATION,
			baseUrl: `${baseUrl}/replicate`
		});

	it('draws an image on the user’s Replicate token', async () => {
		const before = await getBalance(db, USER);
		await image(USER);
		await image(OTHER);
		expect(sent).toEqual([KEY, 'r8_platform']);
		expect((await getBalance(db, USER)).totalCredits).toBe(before.totalCredits);
	});

	it('fails an image whose token Replicate refuses, without drawing it on ours', async () => {
		mode = 401;
		await expect(image(USER)).rejects.toMatchObject({ name: 'OwnKeyError', status: 401 });
		expect(sent).toEqual([KEY]);
		expect(await failedStatus('replicate')).toBe(401);
	});
});
