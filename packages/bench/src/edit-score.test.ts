import { describe, expect, it } from 'vitest';
import { scoreTargets } from './edit-score.js';

const edit = { touch: ['Mayor', 'Town'], notTouch: ['Orchard'], copies: ['Bandits'] };

describe('scoreTargets', () => {
	it('counts a planned copy neither for nor against, wherever it ranks', () => {
		expect(scoreTargets(['Bandits', 'Town', 'Orchard'], edit)).toEqual(
			scoreTargets(['Town', 'Orchard'], edit)
		);
		expect(scoreTargets(['Bandits', 'Town', 'Orchard'], edit)).toMatchObject({
			touchPrecision: 0.5,
			touchRecall: 0.5,
			firstRank: 1,
			spared: 0,
			planned: 2
		});
	});

	it('keeps an edit quiet when only copies were planned', () => {
		const quiet = { touch: [], notTouch: [], copies: ['Bandits'] };
		expect(scoreTargets(['Bandits'], quiet)).toMatchObject({ quiet: true, planned: 0 });
		expect(scoreTargets(['Bandits'], quiet).touchPrecision).toBeUndefined();
	});
});
