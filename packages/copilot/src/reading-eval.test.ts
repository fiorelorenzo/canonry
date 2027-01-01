/**
 * The reading eval (`@canonry/eval`) through the real pipeline, with the model scripted: it says
 * exactly what each case states, and on the English sample world it adds the mistakes a model
 * makes. So this holds what code does with an answer, in all three languages, and says nothing
 * about what a real model answers. `pnpm bench run --suite reading` measures that.
 */
import { closeDb, type Db } from '@canonry/db';
import {
	formatReadingReport,
	readingWorlds,
	runReadingEval,
	type ReadingCase,
	type ReadingWorld
} from '@canonry/eval';
import { nameKey } from '@canonry/lang';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel } from 'ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pipelineReadingDetector } from './reading-eval-adapter.js';
import { insertHomebrewUniverse, insertModelConfig } from './test-helpers.js';
import { openTestDb } from './test-db.js';

const part = (object: string) => ({
	holds: 'now',
	sentence: 1,
	quote: object,
	subject: '@self',
	predicate: 'part_of',
	object
});

/** Answers with mistakes in them, which code has to drop. */
const MISTAKES: Record<string, { claims: unknown[]; names: unknown[] }> = {
	'valdoria-reach/gilded-rat': {
		claims: [
			part('Lantern Quarter'),
			{
				sentence: 2,
				quote: 'keeps it',
				subject: 'Mother Sennah',
				predicate: 'keeps',
				object: '@self',
				holds: 'now'
			},
			// A quote that is not there, and a subject the sentence does not name.
			{
				sentence: 2,
				quote: 'runs it',
				subject: 'Mother Sennah',
				predicate: 'keeps',
				object: '@self',
				holds: 'now'
			},
			{
				sentence: 2,
				quote: 'keeps it',
				subject: 'Aldric Vane',
				predicate: 'keeps',
				object: '@self',
				holds: 'now'
			}
		],
		names: [
			{ name: 'Lantern Quarter', kind: 'place' },
			{ name: 'Mother Sennah', kind: 'character' }
		]
	}
};

const ARTICLE = /^(the |il |lo |la |i |gli |le |l')/i;

/** Whether `name` stands in `sentence` as words of its own: "l'Approdo" is not in "all'Approdo". */
const standsIn = (sentence: string, name: string) =>
	new RegExp(`(?<![\\p{L}\\p{N}])${nameKey(name)}(?![\\p{L}\\p{N}])`, 'u').test(nameKey(sentence));

/** What a model that reads perfectly says of a case: each claim with its sentence, each entry by
 * the words the sentence uses for it, as the prompt asks. */
function faithful(world: ReadingWorld, entry: ReadingCase) {
	const written = (name: string, sentence: string) => {
		const entity = world.entities.find((e) => e.name === name)!;
		if (entity.slug === entry.entry) return '@self';
		const said = [entity.name, ...(entity.aliases ?? [])]
			.flatMap((n) => [n, n.replace(ARTICLE, '')])
			.find((n) => standsIn(sentence, n));
		return said!;
	};
	return {
		claims: entry.expect.map((reading) => ({
			sentence: 0,
			quote: reading.sentence,
			subject: written(reading.subject, reading.sentence),
			predicate: reading.predicate,
			object: world.entities.some((e) => e.name === reading.object)
				? written(reading.object, reading.sentence)
				: reading.object,
			holds: 'now'
		})),
		names: entry.drafts.map((name) => ({ name, kind: 'character' }))
	};
}

function scripted(world: ReadingWorld, entry: ReadingCase): LanguageModel {
	const answer = MISTAKES[`${world.id}/${entry.id}`] ?? faithful(world, entry);
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async () => ({
			content: [{ type: 'text', text: JSON.stringify(answer) }],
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
		await insertModelConfig(db, 'cheap');
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('keeps every stated claim, new name and flag of the nine worlds', async () => {
		const owner = await insertHomebrewUniverse(db);
		const report = await runReadingEval(
			readingWorlds,
			pipelineReadingDetector({
				db,
				userId: owner.ownerUserId,
				modelFactory: (world, entry) => () => scripted(world, entry),
				gateway: (model) => model
			})
		);
		expect(
			report.cases.filter(
				(c) =>
					c.error !== undefined ||
					c.missed.length + c.extra.length + c.draftsMissed.length + c.draftsExtra.length > 0
			)
		).toEqual([]);
		expect(report.contradictions.filter((c) => c.missed.length + c.extra.length > 0)).toEqual([]);
		expect(formatReadingReport(report)).toContain('all mixed');
	}, 240_000);
});
