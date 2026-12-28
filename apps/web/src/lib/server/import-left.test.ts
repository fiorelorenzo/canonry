import type { Db } from '@canonry/db';
import { describe, expect, it } from 'vitest';
import { importLeftReport } from './import-left.ts';

const checkpoint = {
	documents: {
		'doc-1': {
			status: 'finished',
			left: { title: 'Note', path: 'note.md', passages: [{ text: 'A passage.' }], more: 0 }
		}
	}
};

describe('the lists of passages a status poll carries (LOR-2093)', () => {
	it('are none while the job runs, and there once it has ended', async () => {
		const of = (status: 'queued' | 'running' | 'finished') =>
			// A job with no entry matched reads nothing from the database.
			importLeftReport({} as Db, { universeId: 'u', status, checkpoint });

		expect(await of('queued')).toEqual([]);
		expect(await of('running')).toEqual([]);
		expect(await of('finished')).toMatchObject([{ title: 'Note' }]);
	});
});
