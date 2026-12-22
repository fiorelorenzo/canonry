/**
 * LOR-1685: an uploaded file is its uploader's. Somebody else who learns its id can neither
 * preview it nor start an import from it, and an id that is not one names no file.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { previewAgain, previewUpload, startImport } from './import-flow.ts';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

function form(fields: Record<string, string | File>) {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
}

describe('an uploaded file', () => {
	const owner = `up-${randomUUID().slice(0, 8)}`;
	const other = `up-${randomUUID().slice(0, 8)}`;

	it('can be read again only by who uploaded it', async () => {
		const uploaded = await previewUpload(
			form({ file: new File(['# Mill Row\n\nA street of mills.\n'], 'mill-row.md') }),
			{ userId: owner, locale: 'en', generation: true }
		);
		if (!uploaded.ok) throw new Error(uploaded.error);
		const { tempId, playbookId } = uploaded.preview;
		const again = form({ tempId, playbookId, fileName: 'mill-row.md', fileBytes: '1' });

		expect((await previewAgain(again, { userId: owner, locale: 'en', generation: true })).ok).toBe(
			true
		);
		expect(
			await previewAgain(again, { userId: other, locale: 'en', generation: true })
		).toMatchObject({
			ok: false,
			status: 400
		});

		const target = vi.fn(async () => ({ universeId: randomUUID() }));
		expect(
			await startImport(again, { userId: other, locale: 'en', generation: true, target })
		).toMatchObject({
			ok: false,
			status: 400
		});
		expect(target).not.toHaveBeenCalled();
	});

	it('is named by its id alone, never by a path', async () => {
		const traversal = form({ tempId: '../../../etc/passwd', playbookId: 'generic' });
		expect(
			await previewAgain(traversal, { userId: owner, locale: 'en', generation: true })
		).toMatchObject({
			ok: false,
			status: 400
		});
	});
});
