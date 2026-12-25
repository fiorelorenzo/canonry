/**
 * LOR-1893: the floor of the media similarity cache (`SIMILARITY_THRESHOLD`,
 * `packages/media/src/similarity.ts`, SPEC.md §8.2 and §9). A hit serves pictures or sound made
 * for another prompt, so the pairs that must not reuse are the ones that matter: the floor is set
 * above the closest of them.
 *
 *   AI_GATEWAY_API_KEY=... pnpm --filter @canonry/bench media-cache-sweep
 *
 * Image prompts are written as `composePrompt` writes them, sound prompts as a layer of an
 * ambient scene reads.
 */
import { createEmbeddingModel, readGatewayCredentials, type EmbeddingSide } from '@canonry/ai';
import { composePrompt } from '@canonry/media';
import { embedMany } from 'ai';
import { loadEnv, requireEnv } from './env.js';

const image = (name: string, description: string) =>
	composePrompt({
		name,
		description,
		styleModifier: 'oil painting, muted palette',
		feature: 'portrait'
	});

const RAT =
	'An inn in the Lantern Quarter. Mother Sennah keeps it, and the corner seat by the stair is understood to belong to somebody.';
const ALDRIC =
	'Dismissed from the watch in the thaw after the Sable Winter, he still drinks at the Gilded Rat.';

/** Pairs a cache hit would be right for: one request asked twice in nearly the same words. */
const SAME: [string, string][] = [
	[image('The Gilded Rat', RAT), image('The Gilded Rat', RAT.replace('keeps it', 'runs it'))],
	[image('The Gilded Rat', RAT), image('The Gilded Rat', `${RAT} It is warm inside.`)],
	[
		image('Aldric Vane', ALDRIC),
		image('Aldric Vane', ALDRIC.replace('still drinks', 'often drinks'))
	],
	[
		image('Aldric Vane', ALDRIC),
		image('Aldric Vane', ALDRIC.replace('the Gilded Rat.', 'The Gilded Rat'))
	],
	['crackling fireplace in a quiet tavern', 'a crackling fireplace in a quiet tavern'],
	['heavy rain on a wooden roof', 'heavy rain falling on a wooden roof'],
	['distant church bells at dawn', 'church bells in the distance at dawn'],
	['seagulls over a busy harbour', 'seagulls above a busy harbour'],
	['murmuring crowd in a market square', 'a crowd murmuring in a market square'],
	['wind howling through a mountain pass', 'howling wind through a mountain pass']
];

/** Pairs a hit would be wrong for: two requests close in words and not in what they show. */
const DIFFERENT: [string, string][] = [
	[
		image('The Gilded Rat', RAT),
		image(
			'The Silver Eel',
			'An inn in the Lantern Quarter. Old Bram keeps it, and the corner seat by the door is understood to belong to somebody.'
		)
	],
	[
		image('Aldric Vane', ALDRIC),
		image(
			'Sera Voss',
			'Sergeant of the watch, posted to the Bell Quarter since the drowning at the Old Wharf.'
		)
	],
	[
		image('Aldric Vane', ALDRIC),
		image(
			'Bryn Oswald',
			'Named captain of the watch in the thaw after the Sable Winter, he drinks at the Gilded Rat.'
		)
	],
	[
		image('Mother Sennah', 'A field surgeon through the Sable Winter who keeps an inn.'),
		image('Iselde Wrenn', 'Harbour magistrate through the Sable Winter who keeps a ledger.')
	],
	['crackling fireplace in a quiet tavern', 'crackling campfire in a quiet forest'],
	['heavy rain on a wooden roof', 'light rain on a tent canvas'],
	['distant church bells at dawn', 'distant alarm bells at night'],
	['seagulls over a busy harbour', 'crows over a quiet graveyard'],
	['murmuring crowd in a market square', 'angry crowd shouting in a market square'],
	['wind howling through a mountain pass', 'wolves howling in a mountain pass'],
	['lute music in a tavern', 'drum music in a war camp'],
	['water dripping in a deep cave', 'water lapping against a wooden pier']
];

const THRESHOLDS = [0.8, 0.82, 0.84, 0.86, 0.88, 0.9, 0.91, 0.92, 0.93, 0.94, 0.95, 0.96, 0.97];
const CANDIDATES: [id: string, provider: string, model: string, side: EmbeddingSide | undefined][] =
	[
		['qwen3-4b', 'alibaba', 'qwen3-embedding-4b', undefined],
		['voyage-4-large', 'voyage', 'voyage-4-large', undefined],
		['voyage-4-large as documents', 'voyage', 'voyage-4-large', 'document']
	];

const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);

loadEnv();
requireEnv('AI_GATEWAY_API_KEY');
const credentials = readGatewayCredentials(process.env);
for (const [id, provider, modelId, side] of CANDIDATES) {
	const model = createEmbeddingModel(provider, modelId, credentials, side);
	const texts = [...new Set([...SAME, ...DIFFERENT].flat())];
	const { embeddings } = await embedMany({ model, values: texts });
	const unit = new Map(
		texts.map((text, i) => {
			const v = embeddings[i]!;
			const norm = Math.sqrt(dot(v, v));
			return [text, v.map((x) => x / norm)] as const;
		})
	);
	const score = ([a, b]: [string, string]) => dot(unit.get(a)!, unit.get(b)!);
	const same = SAME.map(score);
	const different = DIFFERENT.map(score);
	console.log(
		`\n== ${id}: same ${Math.min(...same).toFixed(3)} to ${Math.max(...same).toFixed(3)}, ` +
			`different ${Math.min(...different).toFixed(3)} to ${Math.max(...different).toFixed(3)}`
	);
	for (const t of THRESHOLDS) {
		console.log(
			`  ${t.toFixed(2)}  reused ${same.filter((s) => s >= t).length}/${same.length}  ` +
				`wrongly reused ${different.filter((s) => s >= t).length}/${different.length}`
		);
	}
}
