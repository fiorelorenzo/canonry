import { describe, expect, it } from 'vitest';
import { versionRow } from './versions.ts';

describe('the row of versions', () => {
	it('keeps each picture beside what was made from it, and one whose parent is gone', () => {
		const row = versionRow([
			{ id: 'a', parentId: null },
			{ id: 'b', parentId: null },
			{ id: 'a1', parentId: 'a' },
			{ id: 'c', parentId: 'gone' },
			{ id: 'a11', parentId: 'a1' }
		]);
		expect(row.map((version) => version.id)).toEqual(['a', 'a1', 'a11', 'b', 'c']);
	});
});
