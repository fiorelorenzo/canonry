import { describe, expect, it } from 'vitest';
import { messages } from './index.ts';

describe('why an entry was touched', () => {
	it('names the link the way the links are named, never by its key', () => {
		const said = messages('it').proposals.evidence.reasonRelation('located_in', 1);
		expect(said).not.toContain('located_in');
		expect(said).toContain(messages('it').relationTypeLabel('located_in')!.label);
	});
});
