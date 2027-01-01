/** LOR-2267: one way a setting says how its save went. */
import { describe, expect, it, vi } from 'vitest';
import { Save } from './save.svelte.ts';

async function run(save: Save, result: object) {
	const update = vi.fn(async () => {});
	const done = await save.submit({} as never);
	expect(save.status).toBe('saving');
	await (done as (input: object) => Promise<void>)({ result, update });
	return update;
}

describe('Save', () => {
	it('says saved, keeping what was typed', async () => {
		const save = new Save();
		const update = await run(save, { type: 'success' });
		expect(save.status).toBe('saved');
		expect(update).toHaveBeenCalledWith({ reset: false });
	});

	it('says the action’s own reason for a refusal', async () => {
		const save = new Save((data) => data?.nameError);
		await run(save, { type: 'failure', data: { nameError: 'Give it a name.' } });
		expect([save.status, save.error]).toEqual(['error', 'Give it a name.']);
	});

	it('keeps the page on an unexpected failure', async () => {
		const save = new Save();
		const update = await run(save, { type: 'error', error: new Error('boom') });
		expect(save.status).toBe('error');
		expect(update).not.toHaveBeenCalled();
	});
});
