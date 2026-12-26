/**
 * LOR-1983: an upload that finds every reader taken waits half a minute, then says the server is
 * busy, in the reader's language, rather than waiting for as long as the others take.
 */
import { openUploadReader } from '@canonry/import';
import { describe, expect, it, vi } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import { previewUpload } from './import-flow.ts';

describe('an upload with every reader taken', () => {
	it('is told to try again after half a minute, in both languages', async () => {
		const bytes = new TextEncoder().encode('x');
		const held = [
			await openUploadReader(bytes, 'a.txt'),
			await openUploadReader(bytes, 'b.txt'),
			await openUploadReader(bytes, 'c.txt')
		];
		// The wait's own timer alone: the processes and their messages stay real.
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		try {
			const locales = ['en', 'it'] as const;
			let answered = false;
			const answers = Promise.all(
				locales.map((locale) => {
					const form = new FormData();
					form.set('file', new File(['# Mill Row'], 'mill.md'));
					return previewUpload(form, { userId: `busy-${locale}`, locale, generation: false });
				})
			).finally(() => (answered = true));
			let waited = 0;
			for (; !answered; waited += 1000) await vi.advanceTimersByTimeAsync(1000);
			expect(waited).toBeGreaterThanOrEqual(30_000);
			expect(await answers).toEqual(
				locales.map((locale) => ({
					ok: false,
					status: 429,
					error: messages(locale).import.upload.errors.serverBusy
				}))
			);
		} finally {
			vi.useRealTimers();
			for (const reader of held) reader.close();
		}
	}, 30_000);
});
