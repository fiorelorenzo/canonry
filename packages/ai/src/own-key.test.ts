/**
 * LOR-1695: own text keys with the operator's switch on. The gateway double is a real HTTP
 * server, so the real gateway client is exercised, and it counts every request with the key it
 * carried.
 */
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import {
	closeDb,
	deleteByoKey,
	eq,
	getBalance,
	InsufficientCreditsError,
	listByoKeys,
	type Db
} from '@canonry/db';
import { byoKeyRefusal, modelCall, operationPrice, user, userBilling } from '@canonry/db/schema';
import { APICallError, generateText, streamText } from 'ai';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeByoKey } from './byo-key.js';
import { createLanguageModel } from './composition.js';
import type { ResolvedModel } from './models.js';
import { checkOwnKey } from './own-key-check.js';
import { OwnKeyError, priceForUser, servedBy } from './own-key.js';
import badOwnKey from './fixtures/gateway-bad-own-key.json' with { type: 'json' };
import { withQuota } from './quota.js';
import { generateImage } from './replicate.js';
import { openTestDb } from './test-db.js';

process.env.BYO_TEXT_KEYS = 'on';

const OPERATION = 'canonry-ai-test-own-key';
const KEY = 'sk-own-0123456789-secret';

const MODEL: ResolvedModel = {
	purpose: 'premium',
	provider: 'openai',
	modelId: 'gpt-test',
	params: { pricePerInputMTok: 2, pricePerOutputMTok: 6, currency: 'EUR', creditsPerEur: 100 }
};

/** How the double answers: on the caller's credential, on ours, with no routing report, or with
 * a refusal or an outage. */
type Mode = 'byok' | 'system' | 'silent' | 401 | 503;

describe('a call on the user’s own key', () => {
	let db: Db;
	let server: http.Server;
	let baseUrl: string;
	let mode: Mode = 'byok';
	/** How long the double takes to answer. */
	let delay = 40;
	/** Every request's sent byok key (or Replicate bearer token), or null. */
	let sent: (string | null)[] = [];
	/** The order in which requests arrived and were answered. */
	let traffic: ('in' | 'out')[] = [];
	let users = 0;

	const routing = (credentialType: string) => ({
		gateway: {
			routing: {
				modelAttempts: [{ providerAttempts: [{ success: true, credentialType }] }]
			}
		}
	});
	const usage = {
		inputTokens: { total: 1000, noCache: 1000 },
		outputTokens: { total: 500, text: 500 }
	};

	beforeAll(async () => {
		process.env.BYO_KEY_ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
		db = openTestDb();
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
				const answer = mode;
				traffic.push('in');
				res.on('close', () => traffic.push('out'));
				// Slow enough that calls started together overlap.
				setTimeout(() => {
					if (answer === 401 || answer === 503) {
						// A provider refusal that quotes the key back, as some do.
						res.writeHead(answer, { 'content-type': 'application/json' });
						res.end(JSON.stringify({ error: { message: `Incorrect API key: ${key}` } }));
						return;
					}
					const metadata = answer === 'silent' ? {} : routing(key === null ? 'system' : answer);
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
				}, delay);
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

	beforeEach(() => {
		mode = 'byok';
		delay = 40;
		sent = [];
		traffic = [];
	});

	/** A fresh account, so no test inherits another's refusals. */
	async function account(saved = true): Promise<string> {
		const id = `test-own-key-${Date.now()}-${++users}`;
		await db
			.insert(user)
			.values({ id, name: 'Own Key', email: `${id}@canonry.invalid`, emailVerified: true });
		await getBalance(db, id);
		if (saved) await storeByoKey(db, id, 'openai', KEY);
		return id;
	}

	async function emptied(userId: string): Promise<string> {
		await db
			.update(userBilling)
			.set({ subscriptionCredits: 0, purchasedCredits: 0 })
			.where(eq(userBilling.userId, userId));
		return userId;
	}

	const model = () =>
		createLanguageModel(MODEL.provider, MODEL.modelId, { apiKey: 'vck_platform', baseUrl });
	const meta = (userId: string) =>
		({ userId, universeId: null, agent: 'loremaster', operation: OPERATION }) as const;

	const ask = (userId: string) =>
		withQuota(
			db,
			MODEL,
			meta(userId),
			() => generateText({ model: model(), prompt: 'hi', maxRetries: 0 }),
			{ extractUsage: () => ({ inputTokens: 1 }) }
		);

	/** The Ask path's shape: what reached the reader, and what it was told instead. */
	async function streamed(userId: string, abortSignal?: AbortSignal) {
		let text = '';
		const errors: unknown[] = [];
		await withQuota(
			db,
			MODEL,
			meta(userId),
			async () => {
				const stream = streamText({
					model: model(),
					prompt: 'hi',
					maxRetries: 0,
					...(abortSignal ? { abortSignal } : {}),
					onError: () => {}
				});
				for await (const part of stream.fullStream) {
					if (part.type === 'text-delta') text += part.text;
					if (part.type === 'error') errors.push(part.error);
				}
			},
			{ extractUsage: () => ({}) }
		);
		return { text, errors };
	}

	const failure = (call: Promise<unknown>) =>
		call.then(
			() => {
				throw new Error('the call was answered');
			},
			(err: unknown) => err as OwnKeyError
		);
	const keyRow = async (userId: string) => (await listByoKeys(db, userId))[0]!;
	const refusals = async (userId: string) =>
		(await db.select().from(byoKeyRefusal).where(eq(byoKeyRefusal.userId, userId))).length;

	it('sends the key, charges nothing, and keeps it out of the result', async () => {
		const userId = await account();
		const before = await getBalance(db, userId);
		const result = await ask(userId);

		expect(sent).toEqual([KEY]);
		expect(result.text).toBe('hello');
		expect(inspect(result, { depth: 20 })).not.toContain(KEY);
		expect((await getBalance(db, userId)).totalCredits).toBe(before.totalCredits);
		expect((await keyRow(userId)).verifiedAt).not.toBeNull();
	});

	it('sends no key for a user who saved none', async () => {
		await ask(await account(false));
		expect(sent).toEqual([null]);
	});

	it('gives nothing from our credentials, records its cost and stops the key', async () => {
		const userId = await account();
		mode = 'system';

		const error = await failure(ask(userId));
		expect(error).toBeInstanceOf(OwnKeyError);
		expect(error.reason).toBe('ours');
		const [row] = await db.select().from(modelCall).where(eq(modelCall.userId, userId));
		expect(Number(row!.credits)).toBe(0);
		expect(Number(row!.costEur)).toBeGreaterThan(0);
		expect((await keyRow(userId)).failedAt).not.toBeNull();

		mode = 'byok';
		expect((await failure(ask(userId))).reason).toBe('quarantined');
		expect(sent).toEqual([KEY]);
	});

	it.each(['system', 401] as const)(
		'gives an account with no credits nothing, and costs one request, twenty at once (%s)',
		async (refusal) => {
			const userId = await emptied(await account());
			mode = refusal;

			const together = await Promise.all(
				Array.from({ length: 20 }, () =>
					streamed(userId).catch((error: unknown) => ({ text: '', errors: [error] }))
				)
			);
			const after = await Promise.all([
				streamed(userId).catch((error: unknown) => ({ text: '', errors: [error] })),
				ask(userId).then(
					(r) => ({ text: r.text, errors: [] }),
					(error: unknown) => ({ text: '', errors: [error] })
				)
			]);

			for (const { text, errors } of [...together, ...after]) {
				expect(text).toBe('');
				expect(errors.length).toBeGreaterThan(0);
			}
			expect(sent).toEqual([KEY]);
			expect(await refusals(userId)).toBe(1);
		},
		30_000
	);

	it('lets calls made together wait for the one that confirms the key', async () => {
		const userId = await account();

		const answers = await Promise.all(Array.from({ length: 5 }, () => streamed(userId)));

		expect(answers.map((a) => a.text)).toEqual(Array(5).fill('hello'));
		expect(sent).toEqual(Array(5).fill(KEY));
		// The first went alone: its answer came before any other was sent.
		expect(traffic.slice(0, 2)).toEqual(['in', 'out']);
	});

	it('reads the report of a call the reader gave up on', async () => {
		const userId = await account();
		mode = 'system';
		delay = 800;
		const reader = new AbortController();
		const gone = streamed(userId, reader.signal).catch(() => {});
		await vi.waitFor(() => expect(sent).toHaveLength(1));
		reader.abort();
		await gone;

		await vi.waitFor(async () => expect((await keyRow(userId)).failedAt).not.toBeNull(), {
			timeout: 5000
		});
	});

	/** The most requests the gateway had open at once. */
	const atOnce = () => {
		let open = 0;
		return Math.max(0, ...traffic.map((event) => (open += event === 'in' ? 1 : -1)));
	};
	const calls = (userId: string) => db.select().from(modelCall).where(eq(modelCall.userId, userId));

	it('gives away at most three answers when a confirmed key stops working', async () => {
		const userId = await account();
		await ask(userId);
		sent = [];
		traffic = [];
		mode = 'system';

		const answers = await Promise.all(
			Array.from({ length: 8 }, () =>
				streamed(userId).catch((error: unknown) => ({ text: '', errors: [error] }))
			)
		);

		// Every answer that was streamed ran on our account: no more than were out together.
		expect(sent).toHaveLength(3);
		expect(answers.filter((a) => a.text !== '').length).toBeLessThanOrEqual(3);
		for (const { errors } of answers) expect(errors.length).toBeGreaterThan(0);
	}, 30_000);

	it('answers every call of an honest key, three at a time', async () => {
		const userId = await account();
		await ask(userId);
		traffic = [];

		const answers = await Promise.all(Array.from({ length: 8 }, () => streamed(userId)));

		expect(answers.map((a) => a.text)).toEqual(Array(8).fill('hello'));
		expect(atOnce()).toBe(3);
	}, 30_000);

	it.each(['saved again', 'deleted and saved again'])(
		'sends nothing on an unconfirmed key while a call is out, though it is %s',
		async (how) => {
			const userId = await account();
			delay = 800;
			const first = streamed(userId);
			await vi.waitFor(() => expect(traffic).toEqual(['in']));
			if (how !== 'saved again') await deleteByoKey(db, userId, 'openai');
			await storeByoKey(db, userId, 'openai', KEY);

			await Promise.all([first, streamed(userId)]);

			expect(traffic.slice(0, 2)).toEqual(['in', 'out']);
		}
	);

	it.each(['streamed', 'generated'])(
		'records what a %s call cost us after its reader had gone',
		async (how) => {
			const userId = await account();
			await ask(userId);
			const before = await calls(userId);
			sent = [];
			mode = 'system';
			// The reader has to be gone before the report arrives.
			delay = 800;
			const reader = new AbortController();
			const gone = (
				how === 'streamed'
					? streamed(userId, reader.signal)
					: withQuota(
							db,
							MODEL,
							meta(userId),
							() =>
								generateText({
									model: model(),
									prompt: 'hi',
									maxRetries: 0,
									abortSignal: reader.signal
								}),
							{ extractUsage: () => ({}) }
						)
			).catch(() => {});
			await vi.waitFor(() => expect(sent).toHaveLength(1));
			reader.abort();
			await gone;

			await vi.waitFor(
				async () => {
					const added = (await calls(userId)).filter((row) => !before.some((b) => b.id === row.id));
					expect(added.filter((row) => Number(row.costEur) > 0)).toMatchObject([
						{ operation: OPERATION, credits: 0, inputTokens: 1000, outputTokens: 500 }
					]);
				},
				{ timeout: 5000 }
			);
		}
	);

	/** A run of two steps, as a turn of Ask is, with something done between them. */
	const twoSteps = (userId: string, between: () => Promise<unknown>) =>
		withQuota(
			db,
			MODEL,
			meta(userId),
			async () => {
				await generateText({ model: model(), prompt: 'hi', maxRetries: 0 });
				await between();
				await generateText({ model: model(), prompt: 'hi', maxRetries: 0 });
			},
			{ extractUsage: () => ({}) }
		);
	const spentBy = async (userId: string) => (await calls(userId)).map((row) => Number(row.credits));

	it('sends no step on our credentials that the balance does not cover, once the key is gone', async () => {
		const userId = await account();
		await ask(userId);
		await emptied(userId);
		sent = [];

		const error = await failure(twoSteps(userId, () => deleteByoKey(db, userId, 'openai')));

		expect(error).toBeInstanceOf(InsufficientCreditsError);
		expect(sent).toEqual([KEY]);
	});

	it('charges a run whose key was deleted between two steps', async () => {
		const userId = await account();
		await ask(userId);
		const before = await getBalance(db, userId);
		sent = [];

		await twoSteps(userId, () => deleteByoKey(db, userId, 'openai'));

		expect(sent).toEqual([KEY, null]);
		expect((await getBalance(db, userId)).totalCredits).toBe(before.totalCredits - 2);
	});

	it('charges a run whose key was saved between two steps', async () => {
		const userId = await account(false);
		const before = await getBalance(db, userId);

		await twoSteps(userId, () => storeByoKey(db, userId, 'openai', KEY));

		expect(sent).toEqual([null, KEY]);
		expect((await getBalance(db, userId)).totalCredits).toBe(before.totalCredits - 2);
		expect(await spentBy(userId)).toContain(2);
	});

	it('reads whose key served the call from a report the gateway sent', () => {
		// Recorded from the gateway with an invented OpenAI key (LOR-1716).
		expect(servedBy(badOwnKey.providerMetadata)).toBe('ours');
	});

	it('holds a call with no report, blames nothing on the key, and tells the operator', async () => {
		const userId = await account();
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		mode = 'silent';

		const { text, errors } = await streamed(userId);

		expect(text).toBe('');
		expect((errors[0] as OwnKeyError).reason).toBe('unconfirmed');
		const row = await keyRow(userId);
		expect(row.failedAt).toBeNull();
		expect(row.retryAfter!.getTime()).toBeGreaterThan(Date.now());
		expect(log).toHaveBeenCalledWith(expect.stringContaining('own_key_unconfirmed'));
		expect((await failure(ask(userId))).reason).toBe('held');
		expect(sent).toEqual([KEY]);
		log.mockRestore();
	});

	it('names the provider and status of a refusal, and works again once replaced', async () => {
		const userId = await account();
		mode = 401;

		const error = await failure(ask(userId));
		expect([error.reason, error.status]).toEqual(['rejected', 401]);
		expect(inspect(error, { depth: 20, showHidden: true })).not.toContain(KEY);
		expect((await keyRow(userId)).failedStatus).toBe(401);

		mode = 'byok';
		await storeByoKey(db, userId, 'openai', KEY);
		expect((await ask(userId)).text).toBe('hello');
		expect((await keyRow(userId)).failedAt).toBeNull();
	});

	it('leaves an outage retryable and holds nothing against the key', async () => {
		const userId = await account();
		mode = 503;

		const error: unknown = await failure(ask(userId));

		expect(APICallError.isInstance(error)).toBe(true);
		expect(error).toMatchObject({ statusCode: 503, isRetryable: true });
		expect(inspect(error, { depth: 20, showHidden: true })).not.toContain(KEY);
		expect((await keyRow(userId)).failedAt).toBeNull();
		expect(await refusals(userId)).toBe(0);
	});

	it('pauses the account’s text keys after three refused calls, whatever is saved next', async () => {
		const userId = await emptied(await account());
		mode = 'system';
		for (let i = 0; i < 3; i++) {
			await storeByoKey(db, userId, 'openai', KEY);
			await failure(ask(userId));
		}

		await storeByoKey(db, userId, 'openai', KEY);
		expect((await priceForUser(db, userId, OPERATION, 'openai')).credits).toBe(2);
		await failure(ask(userId));
		expect(await checkOwnKey(db, userId, 'openai', model)).not.toBe('verified');
		expect(sent).toHaveLength(3);
	});

	it('checks a key with one call that records its cost', async () => {
		const userId = await account();
		const check = () => checkOwnKey(db, userId, 'openai', () => model());

		const routed = await check();
		// Which model is routed to `openai` is shared configuration: none means no call.
		if (routed === 'unrouted') return expect(sent).toEqual([]);
		expect(routed).toBe('verified');
		expect(sent).toEqual([KEY]);

		mode = 'system';
		expect(await check()).toBe('ours');
		expect((await keyRow(userId)).failedAt).not.toBeNull();

		mode = 'byok';
		expect(await check()).toBe('verified');
		expect((await keyRow(userId)).failedAt).toBeNull();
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
		const userId = await account(false);
		await storeByoKey(db, userId, 'replicate', KEY);
		const before = await getBalance(db, userId);
		await image(userId);
		expect(sent).toEqual([KEY]);
		expect((await getBalance(db, userId)).totalCredits).toBe(before.totalCredits);
	});

	it('fails an image whose token Replicate refuses, without drawing it on ours', async () => {
		const userId = await account(false);
		await storeByoKey(db, userId, 'replicate', KEY);
		mode = 401;
		await expect(image(userId)).rejects.toMatchObject({ name: 'OwnKeyError', status: 401 });
		expect(sent).toEqual([KEY]);
		expect((await keyRow(userId)).failedStatus).toBe(401);
	});
});
