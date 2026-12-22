/**
 * LOR-1702: how much may be held in memory at once. A run has two places and one per account,
 * and reading a large stored upload takes the same kind of place an arriving one does.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LARGE_BYTES, takeStoredRead } from './large-work.ts';
import { MAX_RUNNING_IMPORTS, reserveImportRun } from './onboarding.ts';

describe('places for running imports', () => {
	it('gives an account one, and the process no more than its limit', () => {
		expect(MAX_RUNNING_IMPORTS).toBe(2);
		const first = reserveImportRun('a')!;
		expect(first).not.toBeNull();
		expect(reserveImportRun('a')).toBeNull();
		const second = reserveImportRun('b')!;
		expect(second).not.toBeNull();
		expect(reserveImportRun('c')).toBeNull();

		first();
		const third = reserveImportRun('c')!;
		expect(third).not.toBeNull();
		// A second release of a place already given back frees nothing of anybody else's.
		first();
		expect(reserveImportRun('a')).toBeNull();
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

	it('asks no place for a small file or a missing one', async () => {
		const held = [(await takeStoredRead('a', large))!, (await takeStoredRead('b', large))!];
		expect(await takeStoredRead('c', small)).not.toBeNull();
		expect(await takeStoredRead('c', path.join(root, 'gone'))).not.toBeNull();
		for (const release of held) release();
	});
});
