import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '@canonry/db';
import type { ResolvedModel } from '@canonry/ai';
import { bandedSimilarity, EMBEDDING_MATCH_THRESHOLDS, MATCH_THRESHOLDS } from '@canonry/import';
import { benchMatching } from './import-matching.js';

describe("packages/bench uses the product's own matching thresholds (issue #279)", () => {
	// What this defends has not changed since the guard was written: a matching audit found
	// this harness "defines its own thresholds" separately from the product's, and it did - a
	// hand-copied `{ matchAbove: 0.85, newBelow: 0.5 }` beside a comment promising it matched
	// `onboarding.ts`, with nothing enforcing the promise.
	//
	// How it defends it has changed. The first version read this file's source for an
	// `import { MATCH_THRESHOLDS } from '@canonry/import'` statement, and that is the weak
	// form twice over: it passes on any file that spells the import that way whatever it then
	// does with it, and it failed the moment the product stopped exposing one band under that
	// name and started returning the band paired with the scorer it was measured for - a point
	// at which the harness was more correct than before, not less. Asking what
	// `benchMatching` actually resolves is the strong form, and it is indifferent to how any
	// import statement is written.
	//
	// Identity rather than deep equality on purpose: `toEqual` would accept a re-inlined
	// `{ matchAbove: 0.96, newBelow: 0.7 }`, which is the exact regression being watched for,
	// right up until somebody changes the constant and the copy silently keeps the old numbers.
	const NEVER_CALLED_DB = {} as Db;
	const EMBEDDING_MODEL: ResolvedModel = {
		purpose: 'embedding',
		provider: 'alibaba',
		modelId: 'qwen3-embedding-4b',
		params: {}
	};

	let priorKey: string | undefined;
	beforeAll(() => {
		// `benchMatching` reads the gateway credential eagerly, so this harness fails at wiring
		// time rather than mid-run. A placeholder satisfies that: nothing here calls the
		// embedder, and building a gateway-routed model object contacts nothing.
		priorKey = process.env.AI_GATEWAY_API_KEY;
		process.env.AI_GATEWAY_API_KEY ??= 'test-key-not-a-real-credential';
	});
	afterAll(() => {
		if (priorKey === undefined) delete process.env.AI_GATEWAY_API_KEY;
		else process.env.AI_GATEWAY_API_KEY = priorKey;
	});

	it('resolves the embedding scorer against the very band @canonry/import measured for it', () => {
		const matching = benchMatching({
			db: NEVER_CALLED_DB,
			model: EMBEDDING_MODEL,
			userId: 'bench-user',
			universeId: 'bench-universe'
		});

		expect(matching.isLexical).toBe(false);
		expect(matching.thresholds).toBe(EMBEDDING_MATCH_THRESHOLDS);
	});

	it('covers the lexical band too, because two bands are two chances to hand-copy one', () => {
		// The band a credentials-less box resolves. `packages/bench` never runs this branch - it
		// refuses to measure anything through a stand-in - but the pairing it would use is the
		// same function's other answer, and leaving it unchecked is how the first version of
		// this guard came to know about only one of the two constants.
		const lexical = bandedSimilarity(null);

		expect(lexical.isLexical).toBe(true);
		expect(lexical.thresholds).toBe(MATCH_THRESHOLDS);
		expect(lexical.thresholds).not.toBe(EMBEDDING_MATCH_THRESHOLDS);
	});
});
