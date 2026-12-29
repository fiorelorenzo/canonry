/**
 * LOR-1695: every path of the copilot that calls a model carries the key of the person it is billed
 * to, here an editor of somebody else's world, and charges them nothing. The fake model counts its
 * calls and records the key each one carried; `ownKeyModel` is what `createLanguageModel` wraps
 * every production model in.
 */
import { randomBytes } from 'node:crypto';
import { ownKeyModel, resolveModel, storeByoKey } from '@canonry/ai';
import { closeDb, eq, getBalance, saveEntityBody, type Db } from '@canonry/db';
import { creditTransaction, modelCall, universeMember } from '@canonry/db/schema';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAsk } from './ask.js';
import { runAudit } from './audit.js';
import { completeEntry } from './complete.js';
import type { ModelFactory } from './models.js';
import { generatePlanDiffs, planPropagation } from './propagate.js';
import { readEntry } from './reading.js';
import {
	insertEntity,
	insertHomebrewUniverse,
	insertModelConfig,
	insertUser,
	userPromptOf
} from './test-helpers.js';
import { openTestDb } from './test-db.js';

const OWN = 'sk-editor-own-key';

/** One answer every schema of the copilot can parse: unknown keys are dropped. */
function answerFor(prompt: string): string {
	const candidates = prompt.split('Candidate entries:\n')[1] ?? '';
	return JSON.stringify({
		summary: 'A change.',
		after: 'A new body.',
		body: 'A body.',
		type: 'character',
		name: 'A Nephew',
		aliases: [],
		usedSources: [],
		first: '',
		second: '',
		disagree: true,
		topic: 'who led the watch',
		claims: [],
		names: [],
		// What the check of the GM's own words answers (LOR-1976).
		newEntries: 1,
		edits: 'rewrite',
		pointsBack: false,
		affected: Array.from(candidates.matchAll(/^- ([0-9a-f-]{36}):/gm), (m) => ({
			entityId: m[1],
			because: 'c1',
			rationale: 'Named.'
		}))
	});
}

const usage = {
	inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
	outputTokens: { total: 5, text: 5, reasoning: undefined }
};
const servedByOwnKey = {
	gateway: {
		routing: {
			modelAttempts: [{ providerAttempts: [{ success: true, credentialType: 'byok' }] }]
		}
	}
};

/** The key every call carried, or null, in order. */
const carried: (string | null)[] = [];
const keyOf = (options: { providerOptions?: unknown }) =>
	(options.providerOptions as { gateway?: { byok?: Record<string, { apiKey: string }[]> } })
		?.gateway?.byok;

let streamStep = 0;
/** Done while the next streamed call is in flight. */
let during: (() => Promise<unknown>) | undefined;
/** The entry the Ask loop edits, set once it exists. */
let editedSlug = '';
const fromRequest = [{ type: 'source', source: 'request', quote: 'What the GM asked for.' }];

const fake = new MockLanguageModelV4({
	provider: 'test',
	modelId: 'test-model',
	doGenerate: async (options) => {
		carried.push(Object.values(keyOf(options) ?? {})[0]?.[0]?.apiKey ?? null);
		return {
			content: [{ type: 'text', text: answerFor(userPromptOf(options)) }],
			finishReason: { unified: 'stop', raw: undefined },
			usage,
			warnings: [],
			providerMetadata: keyOf(options) ? servedByOwnKey : {}
		};
	},
	doStream: async (options) => {
		carried.push(Object.values(keyOf(options) ?? {})[0]?.[0]?.apiKey ?? null);
		await during?.();
		during = undefined;
		// The Ask loop proposes a new entry, then an edit, then answers.
		const step = streamStep++ % 3;
		const call =
			step === 0
				? {
						toolName: 'propose_entry',
						input: {
							name: 'A Nephew',
							kind: 'character',
							body: 'He keeps to the harbour.',
							summary: 'A nephew for Aldric.',
							evidence: fromRequest
						}
					}
				: step === 1
					? {
							toolName: 'propose_edit',
							input: {
								entry: editedSlug,
								changes: [{ type: 'append', text: 'He retired.' }],
								summary: 'He retired.',
								evidence: fromRequest
							}
						}
					: null;
		return {
			stream: new ReadableStream({
				start(controller) {
					controller.enqueue({ type: 'stream-start', warnings: [] });
					if (call) {
						controller.enqueue({
							type: 'tool-call',
							toolCallId: `call-${streamStep}`,
							toolName: call.toolName,
							input: JSON.stringify(call.input)
						});
					} else {
						controller.enqueue({ type: 'text-start', id: '1' });
						controller.enqueue({ type: 'text-delta', id: '1', delta: 'Done.' });
						controller.enqueue({ type: 'text-end', id: '1' });
					}
					controller.enqueue({
						type: 'finish',
						finishReason: { unified: call ? 'tool-calls' : 'stop', raw: undefined },
						usage,
						providerMetadata: keyOf(options) ? servedByOwnKey : {}
					});
					controller.close();
				}
			})
		};
	}
});

const factory: ModelFactory = (resolved) => ownKeyModel(fake, resolved.provider);
const gateway = <T>(model: T) => model;

describe('the copilot on the key of who is billed (LOR-1695)', () => {
	let db: Db;

	beforeAll(async () => {
		process.env.BYO_KEY_ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
		process.env.BYO_TEXT_KEYS = 'on';
		db = openTestDb();
		for (const purpose of ['cheap', 'premium'] as const) {
			try {
				await insertModelConfig(db, purpose);
			} catch {
				// Another file's row serves.
			}
		}
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('sends it on every path and spends no credits', async () => {
		const owner = await insertUser(db);
		const editor = await insertUser(db);
		const world = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		await db
			.insert(universeMember)
			.values({ universeId: world.id, userId: editor.id, role: 'editor' });
		for (const purpose of ['cheap', 'premium'] as const) {
			await storeByoKey(db, editor.id, (await resolveModel(db, purpose)).provider, OWN);
		}
		const aldric = await insertEntity(db, world.id, {
			type: 'character',
			name: 'Aldric Vane',
			aliases: ['Captain Vane'],
			body: 'Dismissed from the watch, he now answers to the Ashen Ledger.'
		});
		const cairnmouth = await insertEntity(db, world.id, {
			type: 'place',
			name: 'Cairnmouth',
			body: 'A fishing town up the coast.'
		});
		editedSlug = aldric.slug;
		const before = await getBalance(db, editor.id);
		const account = { db, userId: editor.id, universeId: world.id, locale: 'en' as const };
		const run = { modelFactory: factory, gateway };

		/** Runs one path and holds that each of its calls carried the editor's key. */
		async function path(name: string, calls: () => Promise<unknown>) {
			const at = carried.length;
			await calls();
			expect(carried.slice(at).length, name).toBeGreaterThan(0);
			expect(new Set(carried.slice(at)), name).toEqual(new Set([OWN]));
		}

		const newBody = `${cairnmouth.body} Captain Vane led the watch through the second freeze.`;
		let plan: Awaited<ReturnType<typeof planPropagation>>;
		await path('plan', async () => {
			plan = await planPropagation({
				...account,
				...run,
				editedEntityId: cairnmouth.id,
				editedEntityName: cairnmouth.name,
				oldBody: cairnmouth.body,
				newBody
			});
		});
		await path('diffs', () =>
			generatePlanDiffs({
				...account,
				...run,
				planId: plan!.plan.id,
				editedEntityId: cairnmouth.id,
				editedEntityName: cairnmouth.name,
				diff: plan!.diff
			})
		);
		await path('audit', () =>
			runAudit({
				...account,
				...run,
				editedEntityId: cairnmouth.id,
				oldBody: cairnmouth.body,
				newBody
			})
		);
		await path('complete', () => completeEntry({ ...account, ...run, entityId: aldric.id }));
		await path('reading', async () => {
			await saveEntityBody(db, {
				universeId: world.id,
				entityId: aldric.id,
				entityName: aldric.name,
				entityAliases: aldric.aliases,
				authorUserId: editor.id,
				body: 'He lives at Cairnmouth.',
				current: { language: 'en', languageSource: 'detected' }
			});
			await readEntry({ ...account, ...run, entityId: aldric.id });
		});
		const asked = carried.length;
		await path('ask, with its drafts', async () => {
			const answer = await runAsk({
				...account,
				...run,
				question: 'Give Aldric Vane a nephew and retire him.',
				detailLevel: 'normal',
				embedder: async (texts) => texts.map(() => Array.from({ length: 8 }, () => 0.1))
			});
			expect(answer.credits).toBe(0);
			expect(answer.failures).toEqual([]);
			expect(answer.proposals).toHaveLength(2);
		});
		// Three Ask steps, the drafts written inside them, and the check of what was asked.
		expect(carried.length - asked).toBe(4);

		expect((await getBalance(db, editor.id)).totalCredits).toBe(before.totalCredits);
		const rows = await db.select().from(modelCall).where(eq(modelCall.userId, editor.id));
		expect(new Set(rows.map((row) => row.operation))).toEqual(
			new Set([
				'propagate.plan',
				'propagate.diff',
				'audit.flag',
				'entry.complete',
				'reading.extract',
				'ask.retrieval',
				'ask.answer'
			])
		);
		expect(rows.filter((row) => Number(row.credits) !== 0)).toEqual([]);

		// The owner saved no key: the same world, billed to them, goes out on ours.
		const at = carried.length;
		await completeEntry({ ...account, ...run, userId: owner.id, entityId: cairnmouth.id });
		expect(carried.slice(at)).toEqual([null]);
	}, 120_000);

	it('charges a turn, and what it filed, when its key was saved after the first step', async () => {
		const gm = await insertUser(db);
		const world = await insertHomebrewUniverse(db, { ownerUserId: gm.id });
		const aldric = await insertEntity(db, world.id, {
			type: 'character',
			name: 'Aldric Vane',
			body: 'Dismissed from the watch.'
		});
		editedSlug = aldric.slug;
		streamStep = 0;
		await getBalance(db, gm.id);
		const provider = (await resolveModel(db, 'premium')).provider;
		during = () => storeByoKey(db, gm.id, provider, OWN);
		const at = carried.length;

		const answer = await runAsk({
			db,
			userId: gm.id,
			universeId: world.id,
			locale: 'en',
			modelFactory: factory,
			gateway,
			question: 'Give Aldric Vane a nephew and retire him.',
			detailLevel: 'normal',
			embedder: async (texts) => texts.map(() => Array.from({ length: 8 }, () => 0.1))
		});

		expect(carried.slice(at)).toEqual([null, OWN, OWN, OWN]);
		expect(answer.credits).toBe(2);
		const spent = await db
			.select()
			.from(creditTransaction)
			.where(eq(creditTransaction.userId, gm.id));
		expect(spent.map((row) => `${row.operation} ${row.credits}`).sort()).toEqual([
			'ask.answer -2',
			'entry.complete -2',
			'propagate.diff -1'
		]);
	});
});
