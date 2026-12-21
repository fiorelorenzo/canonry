/**
 * The reading eval (`@canonry/eval`) through the real pipeline: each case's entry is saved and read,
 * and the claims and drafts are read back from Postgres. The model is scripted with one answer per
 * case, mistakes included, so this holds what code does with an answer and says nothing about what
 * a real model answers.
 *
 * To score the seeded `cheap` model instead (needs a gateway credential, costs a few calls):
 * `READING_EVAL_REAL=1 AI_GATEWAY_API_KEY=... npx vitest run src/reading-eval.test.ts`.
 */
import { createLanguageModel } from '@canonry/ai';
import { and, closeDb, eq, readEntityCreatePatch, saveEntityBody, type Db } from '@canonry/db';
import { claim, entity, proposal, relationType, revision } from '@canonry/db/schema';
import { readingWorlds, runReadingEval, type ReadingDetector } from '@canonry/eval';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel } from 'ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ModelFactory } from './models.js';
import { readEntry } from './reading.js';
import { insertEntity, insertHomebrewUniverse, insertModelConfig } from './test-helpers.js';
import { openTestDb } from './test-db.js';

const REAL = process.env.READING_EVAL_REAL === '1';

const part = (object: string) => ({
	sentence: 1,
	quote: object,
	subject: '@self',
	predicate: 'part_of',
	object
});

/** What the scripted model says of each case. */
const ANSWERS: Record<string, { claims: unknown[]; names: unknown[] }> = {
	'gilded-rat-en': {
		claims: [
			part('Lantern Quarter'),
			{
				sentence: 2,
				quote: 'keeps it',
				subject: 'Mother Sennah',
				predicate: 'owns',
				object: '@self'
			},
			// A quote that is not there, and a subject the sentence does not name.
			{
				sentence: 2,
				quote: 'runs it',
				subject: 'Mother Sennah',
				predicate: 'owns',
				object: '@self'
			},
			{ sentence: 2, quote: 'keeps it', subject: 'Aldric Vane', predicate: 'owns', object: '@self' }
		],
		names: [
			{ name: 'Lantern Quarter', kind: 'place' },
			{ name: 'Mother Sennah', kind: 'character' }
		]
	},
	'gilded-rat-it': {
		claims: [
			part('Quartiere della Lanterna'),
			{
				sentence: 2,
				quote: 'La gestisce',
				subject: 'Mother Sennah',
				predicate: 'owns',
				object: '@self'
			}
		],
		names: [{ name: 'Quartiere della Lanterna', kind: 'place' }]
	},
	'iselde-wrenn-en': {
		claims: [
			{
				sentence: 2,
				quote: 'She appointed [[Aldric Vane]]',
				subject: '@self',
				predicate: 'appointed',
				object: 'Aldric Vane'
			}
		],
		names: [{ name: 'Aldric Vane', kind: 'character' }]
	},
	'iselde-wrenn-it': {
		claims: [
			{
				sentence: 2,
				quote: 'Ha nominato Aldric Vane',
				subject: '@self',
				predicate: 'appointed',
				object: 'Aldric Vane'
			}
		],
		names: []
	},
	'the-house-is-no-ally-en': { claims: [], names: [] },
	'the-house-is-no-ally-it': { claims: [], names: [] }
};

function scripted(caseId: string): LanguageModel {
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async () => ({
			content: [{ type: 'text', text: JSON.stringify(ANSWERS[caseId]) }],
			finishReason: { unified: 'stop', raw: undefined },
			usage: {
				inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
				outputTokens: { total: 20, text: 20, reasoning: undefined }
			},
			warnings: []
		})
	}) as unknown as LanguageModel;
}

describe('the reading eval through the pipeline (LOR-1299)', () => {
	let db: Db;

	beforeAll(async () => {
		db = openTestDb();
		if (!REAL) await insertModelConfig(db, 'cheap');
	});

	afterAll(async () => {
		await closeDb(db);
	});

	const detector: ReadingDetector = async ({ world, entry }) => {
		const universe = await insertHomebrewUniverse(db);
		const names = new Map<string, string>();
		let target;
		for (const e of world.entities) {
			const row = await insertEntity(db, universe.id, {
				type: e.kind,
				name: e.name,
				aliases: e.aliases ?? []
			});
			names.set(row.id, row.name);
			if (e.slug === entry.entry) target = row;
		}
		await saveEntityBody(db, {
			universeId: universe.id,
			entityId: target!.id,
			entityName: target!.name,
			entityAliases: target!.aliases,
			authorUserId: universe.ownerUserId,
			body: entry.body,
			current: { language: null, languageSource: 'detected' }
		});
		const factory: ModelFactory = REAL
			? (resolved) => createLanguageModel(resolved.provider, resolved.modelId)
			: () => scripted(entry.id);
		await readEntry({
			db,
			userId: universe.ownerUserId,
			universeId: universe.id,
			entityId: target!.id,
			locale: entry.locale,
			modelFactory: factory,
			gateway: (model) => model
		});

		const claims = await db
			.select({
				subject: claim.subjectEntityId,
				predicate: relationType.key,
				object: claim.objectEntityId,
				literal: claim.objectLiteral,
				start: claim.spanStart,
				end: claim.spanEnd,
				body: revision.body
			})
			.from(claim)
			.innerJoin(relationType, eq(relationType.id, claim.predicateId))
			.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
			.where(
				and(
					eq(claim.universeId, universe.id),
					eq(claim.sourceKind, 'reading'),
					eq(claim.status, 'active')
				)
			);
		const drafts = await db
			.select({ patch: proposal.patch })
			.from(proposal)
			.where(and(eq(proposal.universeId, universe.id), eq(proposal.kind, 'draft_entity')));
		// A reading writes into no entry and creates none.
		const after = await db.select().from(entity).where(eq(entity.universeId, universe.id));
		expect(after).toHaveLength(world.entities.length);
		expect(after.find((e) => e.id === target!.id)!.body).toBe(entry.body);

		return {
			readings: claims.map((row) => ({
				subject: names.get(row.subject)!,
				predicate: row.predicate,
				object: row.object ? names.get(row.object)! : String(row.literal!.value),
				sentence: row.body.slice(row.start!, row.end!)
			})),
			drafts: drafts.map((row) => readEntityCreatePatch(row.patch).name)
		};
	};

	it('reads exactly the expected claims and new names of every case, in English and Italian', async () => {
		const report = await runReadingEval(readingWorlds, detector);
		for (const score of report.cases) {
			expect(score, score.caseId).toMatchObject({
				missed: [],
				extra: [],
				draftsMissed: [],
				draftsExtra: []
			});
		}
		expect(report.passed.en.passed).toBe(report.passed.en.total);
		expect(report.passed.it.passed).toBe(report.passed.it.total);
	}, 120_000);
});
