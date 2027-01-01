/** LOR-2091: what the import's page says of the documents it did not read. */
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import JobPage from './+page.svelte';

// The crumbs above the page read who it is for off the page's own data.
vi.mock('$app/state', () => ({ page: { data: { locale: 'en' } } }));

const page = (outcomeNote: string) =>
	render(JobPage, {
		props: {
			data: {
				locale: 'en',
				universe: { name: 'Valdoria', slug: 'valdoria' },
				job: {
					id: 'job',
					status: 'finished',
					processed: 0,
					documentCount: 2,
					outcomeNote,
					interrupted: null,
					upload: { kept: [], dropped: [], skipped: [] },
					left: [],
					rulesPages: {
						kept: [{ title: 'Harbour market' }],
						updated: [],
						edited: [],
						left: [],
						unread: 2
					}
				},
				receipt: {
					pages: [],
					entries: [],
					updates: [],
					links: 0,
					secrets: [],
					lookalikes: [],
					removed: [],
					pictures: []
				},
				pending: 0,
				byParser: false,
				resume: null
			},
			form: null
		} as unknown as Parameters<typeof render<typeof JobPage>>[1]['props']
	}).body;

const times = (html: string) => html.match(/not read/g)?.length ?? 0;

describe('the unread documents of a finished import', () => {
	it('says how many once when that is what the note says', () => {
		expect(times(page(JSON.stringify({ v: 1, kind: 'not_read', documents: 2 })))).toBe(1);
	});

	it('says how many beside a note that says something else', () => {
		expect(
			times(page(JSON.stringify({ v: 1, kind: 'finished', documents: 1, proposals: 1 })))
		).toBe(1);
	});
});
