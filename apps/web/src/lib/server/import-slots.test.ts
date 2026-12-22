/**
 * LOR-1702, LOR-1714: how much may be held in memory at once. A run has two places, and reading
 * a stored upload that is large, or unpacks to something large, takes the same kind of place an
 * arriving one does.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { previewUpload } from './import-flow.ts';
import { LARGE_BYTES, takeLargeSlot, takeStoredRead } from './large-work.ts';
import { MAX_RUNNING_IMPORTS, reserveImportRun } from './onboarding.ts';

/** A few hundred bytes of zip whose directory declares `count` files of `bytes` each. */
function declaring(count: number, bytes: number): Uint8Array<ArrayBuffer> {
	const files = Object.fromEntries(
		Array.from({ length: count }, (_, i) => [`note-${i}.md`, new Uint8Array([35])])
	);
	const zip = new Uint8Array(zipSync(files, { level: 0 }));
	const view = new DataView(zip.buffer);
	for (let at = 0; at + 4 <= zip.length; at++) {
		// A central directory header, and the uncompressed size it declares.
		if (view.getUint32(at, true) === 0x02014b50) view.setUint32(at + 24, bytes, true);
	}
	return zip;
}

describe('places for running imports', () => {
	it('gives the process no more than its limit', () => {
		expect(MAX_RUNNING_IMPORTS).toBe(2);
		const first = reserveImportRun()!;
		const second = reserveImportRun()!;
		expect(second).not.toBeNull();
		expect(reserveImportRun()).toBeNull();

		first();
		// A second release of a place already given back frees nothing of anybody else's.
		first();
		const third = reserveImportRun()!;
		expect(third).not.toBeNull();
		expect(reserveImportRun()).toBeNull();
		second();
		third();
	});
});

describe('places for reading a stored upload', () => {
	let root: string;
	let large: string;
	let small: string;

	beforeAll(async () => {
		root = await mkdtemp(path.join(tmpdir(), 'import-slots-'));
		large = path.join(root, 'large');
		small = path.join(root, 'small');
		await writeFile(large, new Uint8Array(LARGE_BYTES + 1));
		await writeFile(small, new Uint8Array(10));
	});

	afterAll(async () => {
		await rm(root, { recursive: true, force: true });
	});

	it('takes one for a large file, one per account and two in all', async () => {
		const first = (await takeStoredRead('a', large))!;
		expect(first).not.toBeNull();
		expect(await takeStoredRead('a', large)).toBeNull();
		const second = (await takeStoredRead('b', large))!;
		expect(second).not.toBeNull();
		expect(await takeStoredRead('c', large)).toBeNull();
		first();
		const third = (await takeStoredRead('c', large))!;
		expect(third).not.toBeNull();
		second();
		third();
	});

	it('takes one for a small archive that unpacks to 400 MB', async () => {
		const bomb = declaring(8, 50 * 1024 * 1024);
		expect(bomb.byteLength).toBeLessThan(LARGE_BYTES);
		const file = path.join(root, 'bomb');
		await writeFile(file, bomb);

		const read = (await takeStoredRead('a', file))!;
		expect(read).not.toBeNull();
		expect(takeLargeSlot('a')).toBeNull();
		read();

		// Arriving, its body was too small for the request guard to take a place for it.
		const held = takeLargeSlot('a')!;
		const form = new FormData();
		form.set('file', new File([bomb], 'notes.zip'));
		expect(
			await previewUpload(form, { userId: 'a', locale: 'en', generation: true })
		).toMatchObject({ ok: false, status: 429 });
		held();
	});

	it('takes none for a small archive that unpacks small', async () => {
		const file = path.join(root, `${randomUUID()}.zip`);
		await writeFile(file, declaring(2, 100));
		const held = [(await takeStoredRead('a', large))!, (await takeStoredRead('b', large))!];
		expect(await takeStoredRead('c', file)).not.toBeNull();
		for (const release of held) release();
	});

	it('asks no place for a small file or a missing one', async () => {
		const held = [(await takeStoredRead('a', large))!, (await takeStoredRead('b', large))!];
		expect(await takeStoredRead('c', small)).not.toBeNull();
		expect(await takeStoredRead('c', path.join(root, 'gone'))).not.toBeNull();
		for (const release of held) release();
	});
});
