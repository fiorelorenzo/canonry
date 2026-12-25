import { describe, expect, it } from 'vitest';
import {
	createInMemoryWarmBudgetPort,
	sortByDegradationOrder,
	warmTierOf,
	type WarmBudgetPort
} from './budget.js';
import type { WarmArtifactKind } from '@canonry/db/schema';

describe('warmTierOf', () => {
	it('classifies every warm artifact kind into exactly one tier', () => {
		expect(warmTierOf('brief')).toBe('text');
		expect(warmTierOf('context_pack')).toBe('text');
		expect(warmTierOf('npc_draft')).toBe('draft');
		expect(warmTierOf('ambient_pack')).toBe('media');
		expect(warmTierOf('portrait')).toBe('media');
	});
});

describe('sortByDegradationOrder', () => {
	it('attempts text first, then drafts, then media - the reverse of what gets cut', () => {
		const candidates = [
			{ kind: 'portrait' as const, id: 'a' },
			{ kind: 'brief' as const, id: 'b' },
			{ kind: 'npc_draft' as const, id: 'c' },
			{ kind: 'ambient_pack' as const, id: 'd' },
			{ kind: 'context_pack' as const, id: 'e' }
		];
		const sorted = sortByDegradationOrder(candidates).map((c) => c.id);
		expect(sorted).toEqual(['b', 'e', 'c', 'a', 'd']);
	});

	it('keeps relative order within the same tier (stable sort)', () => {
		const candidates = [
			{ kind: 'context_pack' as const, id: 'first' },
			{ kind: 'brief' as const, id: 'second' },
			{ kind: 'brief' as const, id: 'third' }
		];
		expect(sortByDegradationOrder(candidates).map((c) => c.id)).toEqual([
			'first',
			'second',
			'third'
		]);
	});
});

describe('createInMemoryWarmBudgetPort', () => {
	/** Holds and charges, or answers false when the hold is refused. */
	const spend = async (
		port: WarmBudgetPort,
		kind: WarmArtifactKind,
		credits: number
	): Promise<boolean> => {
		const hold = await port.hold({ universeId: 'u1', kind, credits });
		return hold ? hold.spend() : false;
	};

	it('degrades in the fixed order: media stops first, then drafts, text spends to zero', async () => {
		const port = createInMemoryWarmBudgetPort(100);
		expect(await spend(port, 'brief', 65)).toBe(true);
		// 35 remains: media needs to leave 30 behind, drafts 10, text nothing.
		expect(await spend(port, 'portrait', 10)).toBe(false);
		expect(await spend(port, 'npc_draft', 10)).toBe(true);
		expect(await spend(port, 'npc_draft', 20)).toBe(false);
		expect(await spend(port, 'context_pack', 25)).toBe(true);
		expect(await spend(port, 'brief', 1)).toBe(false);
		expect(port.spent).toBe(100);
	});

	it('counts what is held against what is left, until it is released', async () => {
		const port = createInMemoryWarmBudgetPort(10);
		const held = await port.hold({ universeId: 'u1', kind: 'brief', credits: 7 });
		expect(await spend(port, 'brief', 7)).toBe(false);
		await held!.release();
		expect(await spend(port, 'brief', 7)).toBe(true);
		expect(port.spent).toBe(7);
	});
});
