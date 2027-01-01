/** LOR-2267: an Undo that did not take says so. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import { postBack } from './post-back.ts';
import { toasts } from './toasts.svelte.ts';

const answer = vi.hoisted(() => ({ type: 'success' }));
vi.mock('$app/forms', () => ({ deserialize: () => answer }));
vi.mock('$app/navigation', () => ({ invalidateAll: async () => {} }));
vi.mock('$app/state', () => ({ page: { data: { locale: 'it' } } }));

describe('postBack', () => {
	beforeEach(() => {
		toasts.current = null;
		answer.type = 'success';
		vi.stubGlobal('fetch', async () => new Response(''));
	});

	it('says nothing when the act was taken back', async () => {
		expect(await postBack('?/add', {})).toBe(true);
		expect(toasts.current).toBeNull();
	});

	it.each(['failure', 'error'])('says it was not restored on a %s', async (type) => {
		answer.type = type;
		expect(await postBack('?/add', {})).toBe(false);
		expect(toasts.current?.text).toBe(messages('it').controls.notRestored);
	});

	it('says it when the request never arrives', async () => {
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('offline');
		});
		expect(await postBack('?/add', {})).toBe(false);
		expect(toasts.current?.text).toBe(messages('it').controls.notRestored);
	});
});
