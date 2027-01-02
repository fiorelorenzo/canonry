/**
 * What the reading pass, run on every save, reads out of an entry (LOR-1299, LOR-1310): the
 * product's own `readEntry` on the reading worlds of `@canonry/eval` (`valdoria`: the three
 * sample worlds in English, Italian and both), on the sentences it was never tuned on
 * (`holdout`) and on sentences that say what holds now, held before or does not hold yet
 * (`tense`, LOR-2254), scored by `runReadingEval`. A `flags` case is what the rules then raise
 * over what was read from the cases of one contradiction.
 */
import { createHash } from 'node:crypto';
import { pipelineReadingDetector } from '@canonry/copilot';
import {
	readingWorlds,
	runReadingEval,
	type DetectedReading,
	type ReadingCase,
	type ReadingContradiction,
	type ReadingDetector,
	type ReadingWorld
} from '@canonry/eval';
import { holdoutNameWorlds, holdoutOwnershipWorlds, holdoutWorlds } from '../reading-holdout.js';
import { precisionWorlds } from '../reading-precision.js';
import { tenseWorlds } from '../reading-tense.js';
import { defineSuite, type Metrics, type Tier, type World } from '../suite.js';

type Item = { id: string; world: ReadingWorld } & (
	{ entry: ReadingCase } | { contradiction: ReadingContradiction }
);

const WORLDS: Record<string, readonly ReadingWorld[]> = {
	valdoria: readingWorlds,
	holdout: [...holdoutWorlds, ...holdoutNameWorlds, ...holdoutOwnershipWorlds],
	tense: tenseWorlds,
	precision: precisionWorlds
};

/** A smoke run reads one sample world: the one written in both languages. */
const SMOKE_WORLD = 'valdoria-reach-mixed';

function casesOf(tier: Tier, world: World): Item[] {
	const worlds = (WORLDS[world.id] ?? []).filter(
		(w) => tier !== 'smoke' || world.id !== 'valdoria' || w.id === SMOKE_WORLD
	);
	return worlds.flatMap((w) => [
		...w.cases.map((entry) => ({ id: `${w.id}/${entry.id}`, world: w, entry })),
		...w.contradictions.map((contradiction) => ({
			id: `${w.id}/flags/${contradiction.id}`,
			world: w,
			contradiction
		}))
	]);
}

/** One entry's claims and new names, scored alone. */
async function scoreEntry(
	detector: ReadingDetector,
	world: ReadingWorld,
	entry: ReadingCase,
	read: Map<string, DetectedReading>,
	at: string,
	keep: (value: unknown) => void
): Promise<Metrics> {
	let detected: DetectedReading;
	try {
		detected = await detector({ world, entry });
	} catch (error) {
		// The adapter refuses a reading that changed an entry's text or made an entry.
		if (error instanceof Error && error.message.includes('wrote into canon')) {
			return { canonUntouched: false };
		}
		throw error;
	}
	read.set(at, detected);
	keep({ body: entry.body, ...detected });
	const report = await runReadingEval(
		[{ ...world, cases: [entry], contradictions: [] }],
		() => detected
	);
	const totals = report.locales[world.locale];
	const score = report.cases[0]!;
	return {
		canonUntouched: true,
		evidenceInSource: detected.readings.every((r) => entry.body.includes(r.sentence)),
		exact: totals.passed === 1,
		precision: totals.read === 0 ? 1 : totals.correct / totals.read,
		recall: totals.expected === 0 ? 1 : totals.correct / totals.expected,
		extraClaims: score.extra.length,
		missedClaims: score.missed.length
	};
}

export const readingSuite = defineSuite<Item>({
	id: 'reading',
	worlds: ['valdoria', 'holdout', 'tense', 'precision'],
	metrics: {
		canonUntouched: { kind: 'invariant', direction: 'higher' },
		evidenceInSource: { kind: 'invariant', direction: 'higher' },
		exact: { kind: 'quality', direction: 'higher' },
		precision: { kind: 'quality', direction: 'higher' },
		recall: { kind: 'quality', direction: 'higher' },
		flagRecall: { kind: 'quality', direction: 'higher' },
		noExtraFlag: { kind: 'quality', direction: 'higher' },
		extraClaims: { kind: 'info', direction: 'lower' },
		missedClaims: { kind: 'info', direction: 'lower' }
	},
	digest: (world) => createHash('sha256').update(JSON.stringify(WORLDS[world.id])).digest('hex'),
	cases: casesOf,
	async prepare(ctx) {
		const detector = pipelineReadingDetector({
			db: ctx.db,
			userId: ctx.userId,
			modelFactory: () => ctx.modelFactory,
			gateway: ctx.gateway
		});
		/** What each entry case read, for the flags case that holds them together. */
		const read = new Map<string, DetectedReading>();
		return async (item) => {
			if ('entry' in item) {
				return scoreEntry(detector, item.world, item.entry, read, item.id, ctx.keep);
			}
			const { world, contradiction } = item;
			const cases = world.cases.filter((c) => contradiction.cases.includes(c.id));
			const report = await runReadingEval(
				[{ ...world, cases, contradictions: [contradiction] }],
				({ entry }) => {
					const found = read.get(`${world.id}/${entry.id}`);
					if (!found) throw new Error(`no reading of ${entry.id} to raise flags over`);
					return found;
				}
			);
			const [score] = report.contradictions;
			if (!score) throw new Error('a case of the contradiction was not read');
			const expected = contradiction.expect.length;
			return {
				flagRecall: expected === 0 ? 1 : (expected - score.missed.length) / expected,
				noExtraFlag: score.extra.length === 0
			};
		};
	}
});
