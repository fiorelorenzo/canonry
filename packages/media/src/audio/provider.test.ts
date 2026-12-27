/**
 * ElevenLabsAudioProvider against a local HTTP stub standing in for the real ElevenLabs
 * API (mirrors ../../ai/src/replicate.test.ts's own pattern for the sibling REST
 * provider) - the real ElevenLabs API itself is never reached here; see this package's
 * report for the live call this same request shape was verified against.
 */
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { inspect } from 'node:util';
import type { AddressInfo } from 'node:net';
import { computeCost, storeByoKey, type ModelParams } from '@canonry/ai';
import { closeDb, eq, getBalance, inArray, type Db } from '@canonry/db';
import { byoKey, modelCall, user, userBilling } from '@canonry/db/schema';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ProviderLimiter } from '../concurrency.js';
import {
	AUDIO_DURATION_SECONDS,
	ELEVENLABS_MODEL_ID,
	ELEVENLABS_PROVIDER,
	ElevenLabsAudioProvider,
	ElevenLabsMissingCostHeaderError,
	ElevenLabsQuotaExceededError,
	ElevenLabsRequestError,
	ElevenLabsThrottledError,
	ELEVENLABS_THROTTLE_MAX_ATTEMPTS,
	FakeAudioProvider,
	tinyWavBytes
} from './provider.js';
import { openTestDb } from '../test-db.js';

const TEST_OPERATION = 'audio.layer';
const TEST_USER_IDS = [
	'test-user-audio-provider-1',
	'test-user-audio-provider-2',
	'test-user-audio-provider-3',
	'test-user-audio-provider-4',
	'test-user-audio-provider-5',
	'test-user-audio-provider-6',
	'test-user-audio-provider-7',
	'test-user-audio-provider-8',
	'test-user-audio-provider-9'
];

function readWavHeader(bytes: Uint8Array) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return {
		riff: String.fromCharCode(...bytes.slice(0, 4)),
		wave: String.fromCharCode(...bytes.slice(8, 12)),
		fmt: String.fromCharCode(...bytes.slice(12, 16)),
		audioFormat: view.getUint16(20, true),
		channels: view.getUint16(22, true),
		sampleRate: view.getUint32(24, true),
		bitsPerSample: view.getUint16(34, true),
		data: String.fromCharCode(...bytes.slice(36, 40))
	};
}

describe('tinyWavBytes (#68)', () => {
	it('encodes a real, valid, decodable mono 16-bit PCM WAV file', () => {
		const bytes = tinyWavBytes();
		const header = readWavHeader(bytes);
		expect(header).toEqual({
			riff: 'RIFF',
			wave: 'WAVE',
			fmt: 'fmt ',
			audioFormat: 1, // PCM
			channels: 1,
			sampleRate: 8000,
			bitsPerSample: 16,
			data: 'data'
		});
		// Real audio, not silence or an empty buffer - some sample is non-zero.
		const samples = new Int16Array(
			bytes.buffer,
			bytes.byteOffset + 44,
			(bytes.byteLength - 44) / 2
		);
		expect(Array.from(samples).some((sample) => sample !== 0)).toBe(true);
	});

	it('honours a requested duration and sample rate', () => {
		const bytes = tinyWavBytes({ durationSeconds: 1, sampleRate: 4000 });
		const header = readWavHeader(bytes);
		expect(header.sampleRate).toBe(4000);
		expect(bytes.byteLength).toBe(44 + 4000 * 2);
	});
});

describe('FakeAudioProvider (#68)', () => {
	it('returns a real decodable WAV, records every call, never touches credits', async () => {
		const provider = new FakeAudioProvider();
		const audio = await provider.generate({
			prompt: 'gentle rain falling on leaves',
			loop: true,
			userId: 'user-1',
			universeId: 'universe-1',
			operation: TEST_OPERATION
		});

		expect(audio.mimeType).toBe('audio/wav');
		expect(readWavHeader(audio.bytes).riff).toBe('RIFF');
		expect(provider.calls).toHaveLength(1);
		expect(provider.calls[0]?.loop).toBe(true);
	});

	it('gives two different prompts audibly different tones (deterministic per prompt)', async () => {
		const provider = new FakeAudioProvider();
		const rain = await provider.generate({
			prompt: 'gentle rain falling on leaves',
			loop: true,
			userId: 'user-1',
			universeId: 'universe-1',
			operation: TEST_OPERATION
		});
		const thunder = await provider.generate({
			prompt: 'distant thunder rumble',
			loop: false,
			userId: 'user-1',
			universeId: 'universe-1',
			operation: TEST_OPERATION
		});
		expect(Array.from(rain.bytes)).not.toEqual(Array.from(thunder.bytes));
	});
});

describe('ElevenLabsAudioProvider (#68, against a local HTTP stub)', () => {
	let db: Db;
	let server: http.Server;
	let baseUrl: string;
	let requests: Array<{
		method: string | undefined;
		url: string | undefined;
		headers: http.IncomingHttpHeaders;
		body: string;
	}>;
	let respond: (req: http.IncomingMessage, res: http.ServerResponse) => void;

	beforeAll(async () => {
		db = openTestDb();
		await db
			.insert(user)
			.values(
				TEST_USER_IDS.map((id) => ({
					id,
					name: 'Test User',
					email: `${id}@canonry.invalid`,
					emailVerified: true
				}))
			)
			.onConflictDoNothing();
	});

	afterAll(async () => {
		await db.delete(modelCall).where(inArray(modelCall.userId, TEST_USER_IDS));
		await db.delete(userBilling).where(inArray(userBilling.userId, TEST_USER_IDS));
		await db.delete(user).where(inArray(user.id, TEST_USER_IDS));
		await closeDb(db);
	});

	beforeEach(async () => {
		requests = [];
		respond = (_req, res) => {
			res.setHeader('content-type', 'audio/mpeg');
			// 27: the real flat rate measured for an explicit 5s duration_seconds (issue #233's
			// table), which is what every stub request in this file now sends.
			res.setHeader('character-cost', '27');
			res.end(Buffer.from('fake-mp3-bytes'));
		};
		server = http.createServer((req, res) => {
			let body = '';
			req.on('data', (chunk) => (body += chunk));
			req.on('end', () => {
				requests.push({ method: req.method, url: req.url, headers: req.headers, body });
				respond(req, res);
			});
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as AddressInfo;
		baseUrl = `http://127.0.0.1:${port}`;
	});

	afterEach(async () => {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	function providerFor(
		overrides: { modelParams?: ModelParams; throttleBaseDelayMs?: number } = {}
	): ElevenLabsAudioProvider {
		return new ElevenLabsAudioProvider({
			db,
			baseUrl,
			elevenLabsApiToken: 'elevenlabs-secret',
			limiter: new ProviderLimiter(),
			agent: 'media',
			...overrides
		});
	}

	it('posts to ElevenLabs sound-generation with the xi-api-key header, and charges audio.layer', async () => {
		const userId = TEST_USER_IDS[0]!;
		const audio = await providerFor().generate({
			prompt: 'gentle rain falling on leaves',
			loop: true,
			userId,
			universeId: null,
			operation: TEST_OPERATION
		});

		expect(audio.mimeType).toBe('audio/mpeg');
		expect(Buffer.from(audio.bytes).toString()).toBe('fake-mp3-bytes');

		expect(requests).toHaveLength(1);
		const request = requests[0]!;
		expect(request.method).toBe('POST');
		expect(request.url).toBe('/v1/sound-generation?output_format=mp3_44100_128');
		expect(request.headers['xi-api-key']).toBe('elevenlabs-secret');
		const body = JSON.parse(request.body) as Record<string, unknown>;
		expect(body).toEqual({
			text: 'gentle rain falling on leaves',
			model_id: ELEVENLABS_MODEL_ID,
			prompt_influence: 0.8,
			loop: true,
			duration_seconds: AUDIO_DURATION_SECONDS
		});

		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, userId));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.provider).toBe(ELEVENLABS_PROVIDER);
		expect(rows[0]?.modelId).toBe(ELEVENLABS_MODEL_ID);
		expect(rows[0]?.operation).toBe(TEST_OPERATION);
		expect(rows[0]?.credits).toBeCloseTo(12, 6); // the real seeded audio.layer price
		// The real bill from the stubbed character-cost header (issue #116), not derived
		// from duration_seconds and a rate.
		expect(rows[0]?.providerCredits).toBe(27);
		// AUDIO_MODEL_PARAMS prices at 0 on this plan - computeCost still runs, it just
		// multiplies by a real, measured zero (see the dedicated test below for proof this
		// is computeCost and not a hardcoded literal).
		expect(rows[0]?.costEur).toBe(0);
	});

	it('sends the GM’s own ElevenLabs key and charges nothing (LOR-1695)', async () => {
		process.env.BYO_KEY_ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
		const userId = TEST_USER_IDS[0]!;
		await storeByoKey(db, userId, ELEVENLABS_PROVIDER, 'xi-own-0123456789');
		const request = {
			prompt: 'gentle rain falling on leaves',
			loop: true,
			userId,
			universeId: null,
			operation: TEST_OPERATION
		};
		const before = await db.select().from(modelCall).where(eq(modelCall.userId, userId));

		await providerFor().generate(request);
		expect(requests.at(-1)!.headers['xi-api-key']).toBe('xi-own-0123456789');

		respond = (_req, res) => {
			res.statusCode = 401;
			res.end('{"detail":"invalid key xi-own-0123456789"}');
		};
		const error = await providerFor()
			.generate(request)
			.then(
				() => null,
				(err: unknown) => err
			);
		expect(error).toMatchObject({ name: 'OwnKeyError', status: 401 });
		expect(inspect(error, { depth: 10 })).not.toContain('xi-own-0123456789');
		// Refused on the GM's key is not retried on ours.
		expect(requests).toHaveLength(2);

		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, userId));
		expect(rows.slice(before.length).map((row) => row.credits)).toEqual([0, 0]);
		await db.delete(byoKey).where(eq(byoKey.userId, userId));
	});

	it('generates exactly one of parallel layers on credit for one (LOR-1972)', async () => {
		const userId = TEST_USER_IDS[8]!;
		await getBalance(db, userId);
		await db
			.update(userBilling)
			.set({ subscriptionCredits: 12, purchasedCredits: 0 })
			.where(eq(userBilling.userId, userId));

		const results = await Promise.allSettled(
			Array.from({ length: 4 }, () =>
				providerFor().generate({
					prompt: 'a distant bell',
					loop: false,
					userId,
					universeId: null,
					operation: TEST_OPERATION
				})
			)
		);

		expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
		expect(requests).toHaveLength(1);
		expect((await getBalance(db, userId)).totalCredits).toBe(0);
	});

	it('records a row and rethrows on a non-2xx response, without charging', async () => {
		respond = (_req, res) => {
			res.statusCode = 422;
			res.end('rejected: disallowed content');
		};
		const userId = TEST_USER_IDS[1]!;

		await expect(
			providerFor().generate({
				prompt: 'a forbidden sound',
				loop: false,
				userId,
				universeId: null,
				operation: TEST_OPERATION
			})
		).rejects.toBeInstanceOf(ElevenLabsRequestError);

		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, userId));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.credits).toBe(0);
		expect(rows[0]?.costEur).toBe(0);
		expect(rows[0]?.providerCredits).toBeNull();
	});

	it('computes cost_eur from computeCost against AUDIO_MODEL_PARAMS, not a hardcoded zero', async () => {
		respond = (_req, res) => {
			res.setHeader('content-type', 'audio/mpeg');
			res.setHeader('character-cost', '27');
			res.end(Buffer.from('fake-mp3-bytes'));
		};
		const userId = TEST_USER_IDS[2]!;
		// A rate the real account is not on today (AUDIO_MODEL_PARAMS is 0) - proves the
		// recorded cost_eur tracks whatever price computeCost is given, rather than a
		// literal 0 that would coincidentally match the real, zero-priced account too.
		const nonZeroParams: ModelParams = { currency: 'USD', pricePerProviderCredit: 0.01 };

		await providerFor({ modelParams: nonZeroParams }).generate({
			prompt: 'a sound with a real plan price',
			loop: false,
			userId,
			universeId: null,
			operation: TEST_OPERATION
		});

		const expectedCostEur = computeCost(nonZeroParams, {
			inputTokens: 0,
			outputTokens: 0,
			embeddingTokens: 0,
			images: 0,
			providerCredits: 27
		}).costEur;
		expect(expectedCostEur).toBeGreaterThan(0);

		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, userId));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.providerCredits).toBe(27);
		expect(rows[0]?.costEur).toBeCloseTo(expectedCostEur, 8);
	});

	it('fails loudly instead of silently recording nothing when character-cost is missing', async () => {
		respond = (_req, res) => {
			res.setHeader('content-type', 'audio/mpeg');
			res.end(Buffer.from('fake-mp3-bytes'));
			// Deliberately no character-cost header.
		};
		const userId = TEST_USER_IDS[3]!;

		await expect(
			providerFor().generate({
				prompt: 'a sound whose real cost never comes back',
				loop: false,
				userId,
				universeId: null,
				operation: TEST_OPERATION
			})
		).rejects.toBeInstanceOf(ElevenLabsMissingCostHeaderError);

		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, userId));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.credits).toBe(0);
		expect(rows[0]?.costEur).toBe(0);
		expect(rows[0]?.providerCredits).toBeNull();
	});

	it('raises ElevenLabsQuotaExceededError on the account monthly-cap error shape, not a generic request error', async () => {
		respond = (_req, res) => {
			res.statusCode = 401;
			res.setHeader('content-type', 'application/json');
			res.end(
				JSON.stringify({
					detail: {
						status: 'quota_exceeded',
						message: 'This request exceeds your quota of 10000. You have 0 credits remaining.'
					}
				})
			);
		};
		const userId = TEST_USER_IDS[4]!;

		await expect(
			providerFor().generate({
				prompt: 'one sound too many this month',
				loop: false,
				userId,
				universeId: null,
				operation: TEST_OPERATION
			})
		).rejects.toBeInstanceOf(ElevenLabsQuotaExceededError);

		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, userId));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.credits).toBe(0);
	});

	// #337: the live probe of 2026-08-23 caught ElevenLabs refusing a sound generation
	// with a 429 whose body is
	// {"detail":{"type":"rate_limit_error","code":"concurrent_limit_exceeded",...,"status":"too_many_concurrent_requests",...}}
	// and with no Retry-After header and no reset time anywhere in the response. These
	// three are the contract that came out of it: a throttle that clears is still one
	// model_call row and one charge; a throttle that never clears gives up at the bound
	// and is recorded but not charged; and the account's own monthly cap is never retried
	// even when it arrives with the same 429 status the throttle does.
	const THROTTLE_BODY = JSON.stringify({
		detail: {
			type: 'rate_limit_error',
			code: 'concurrent_limit_exceeded',
			message:
				'Too many concurrent requests. Your current subscription is associated with a ' +
				'maximum of 4 concurrent requests (running in parallel).',
			status: 'too_many_concurrent_requests',
			request_id: '332f31193d4ee91902a0cd173439968d',
			docs_url:
				'https://elevenlabs.io/docs/eleven-api/resources/errors#rate-limiting-and-concurrency'
		}
	});

	it('retries a concurrency 429 and charges exactly once when it clears (#337)', async () => {
		let attempts = 0;
		respond = (_req, res) => {
			attempts += 1;
			if (attempts === 1) {
				res.statusCode = 429;
				res.setHeader('content-type', 'application/json');
				// Deliberately no Retry-After: that is what the real 429 does.
				res.end(THROTTLE_BODY);
				return;
			}
			res.setHeader('content-type', 'audio/mpeg');
			res.setHeader('character-cost', '27');
			res.end(Buffer.from('fake-mp3-bytes'));
		};
		const userId = TEST_USER_IDS[5]!;

		const audio = await providerFor({ throttleBaseDelayMs: 1 }).generate({
			prompt: 'gentle rain falling on leaves',
			loop: true,
			userId,
			universeId: null,
			operation: TEST_OPERATION
		});

		expect(Buffer.from(audio.bytes).toString()).toBe('fake-mp3-bytes');
		expect(attempts).toBe(2); // one refused, then one that got through

		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, userId));
		expect(rows).toHaveLength(1); // one row for the layer, not one per attempt
		expect(rows[0]?.credits).toBeCloseTo(12, 6); // one charge, the seeded audio.layer price
		expect(rows[0]?.providerCredits).toBe(27); // and one provider bill, not two
	});

	it('gives up at the bound with ElevenLabsThrottledError, recorded but never charged (#337)', async () => {
		let attempts = 0;
		respond = (_req, res) => {
			attempts += 1;
			res.statusCode = 429;
			res.setHeader('content-type', 'application/json');
			res.end(THROTTLE_BODY);
		};
		const userId = TEST_USER_IDS[6]!;

		await expect(
			providerFor({ throttleBaseDelayMs: 1 }).generate({
				prompt: 'a sound nobody has a free slot for',
				loop: true,
				userId,
				universeId: null,
				operation: TEST_OPERATION
			})
		).rejects.toBeInstanceOf(ElevenLabsThrottledError);

		expect(attempts).toBe(ELEVENLABS_THROTTLE_MAX_ATTEMPTS);

		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, userId));
		// Still one row, so an account that is repeatedly throttled shows up in model_call
		// rather than vanishing, and still no charge for a layer that never arrived.
		expect(rows).toHaveLength(1);
		expect(rows[0]?.credits).toBe(0);
		expect(rows[0]?.providerCredits).toBeNull();
	});

	it('never retries a quota-exceeded body, even when it arrives as a 429 (#337)', async () => {
		let attempts = 0;
		respond = (_req, res) => {
			attempts += 1;
			res.statusCode = 429;
			res.setHeader('content-type', 'application/json');
			res.end(
				JSON.stringify({
					detail: {
						status: 'quota_exceeded',
						message: 'This request exceeds your quota of 10000. You have 0 credits remaining.'
					}
				})
			);
		};
		const userId = TEST_USER_IDS[7]!;

		await expect(
			providerFor({ throttleBaseDelayMs: 1 }).generate({
				prompt: 'one sound too many this month, refused as a 429',
				loop: false,
				userId,
				universeId: null,
				operation: TEST_OPERATION
			})
		).rejects.toBeInstanceOf(ElevenLabsQuotaExceededError);

		// The point of the test: a spent monthly cap is a hard stop, so exactly one request
		// went out. Retrying it would be asking a plan limit to change its mind four times.
		expect(attempts).toBe(1);

		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, userId));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.credits).toBe(0);
	});
});
