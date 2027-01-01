/** LOR-2267: a refused save names the card it belongs to, in the catalogue's words. */
import { describe, expect, it } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import { actions } from './+page.server.js';

const add = async (fields: Record<string, string>) => {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	const result = await actions.add!({
		request: new Request('http://localhost/settings/keys', { method: 'POST', body }),
		locals: { user: { id: 'gm' }, locale: 'en' }
	} as never);
	return (result as unknown as { data: { error: string; provider?: string } }).data;
};

describe('saving a key', () => {
	it('says a truncated key is too short, on its own card', async () => {
		expect(await add({ provider: 'replicate', apiKey: 'r8_1' })).toEqual({
			error: messages('en').settings.keys.addKeyTooShort,
			provider: 'replicate'
		});
	});

	it('says which card an empty field is on', async () => {
		expect(await add({ provider: 'elevenlabs', apiKey: '  ' })).toMatchObject({
			provider: 'elevenlabs'
		});
	});
});
