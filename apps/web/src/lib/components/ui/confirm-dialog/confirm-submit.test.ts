/** LOR-2267: a refused confirm reads the page again, so the next press acts on what is there. */
import { describe, expect, it, vi } from 'vitest';
import { confirmSubmit } from './confirm-submit.ts';

const invalidateAll = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('$app/navigation', () => ({ invalidateAll }));

async function run(result: object) {
	const said: { error?: string; done: boolean } = { done: false };
	const submit = confirmSubmit({
		fallback: () => 'Not saved',
		busy: () => {},
		error: (text) => (said.error = text),
		done: () => (said.done = true)
	});
	const after = await submit({} as never);
	await (after as (input: object) => Promise<void>)({ result, update: async () => {} });
	return said;
}

describe('confirmSubmit', () => {
	it('keeps the dialog on a refusal and reads the page again', async () => {
		invalidateAll.mockClear();
		expect(await run({ type: 'failure', data: { message: 'Changed' } })).toEqual({
			error: 'Changed',
			done: false
		});
		expect(invalidateAll).toHaveBeenCalledOnce();
	});

	it('closes on a yes', async () => {
		expect((await run({ type: 'success' })).done).toBe(true);
	});
});
