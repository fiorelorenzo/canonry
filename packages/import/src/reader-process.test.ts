// LOR-1983: what a parser that misbehaves costs the process that asked for the reading.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { ArchiveSourceReader, PathTraversalError } from './archive.js';
import { documentsForPlaybook } from './documents.js';
import {
	openUploadReader,
	UploadReaderBusyError,
	UploadReaderClosedError,
	UploadReaderCrashedError,
	UploadReaderStartError,
	UploadTooHeavyError
} from './reader-process.js';
import { uploadRefusalReason } from './refusal.js';
import { SourceNotFoundError } from './sources.js';

const fixture = (name: string) =>
	fileURLToPath(new URL(`../test/fixtures/reader/${name}`, import.meta.url));
const faulty = fixture('faulty-reader.mjs');

const upload = (files: Record<string, string>) =>
	zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])));

const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

describe('reading in a process of its own', () => {
	it('refuses a parse that never ends, while this process keeps running', async () => {
		const reader = await openUploadReader(
			upload({ 'loop.txt': 'x', 'ok.txt': 'fine' }),
			'export.zip',
			{ entry: faulty, deadlineMs: 2000 }
		);
		// A real timer on purpose: that it fires at all while the reader hangs is the claim.
		let ticks = 0;
		const timer = setInterval(() => (ticks += 1), 20);
		try {
			const refused = await reader.read('loop.txt').catch((error: unknown) => error);
			expect(refused).toBeInstanceOf(UploadTooHeavyError);
			expect((refused as Error).message).toContain('deadline');
			expect(uploadRefusalReason(refused)).toBe('too_large_unpacked');
			expect(ticks).toBeGreaterThan(20);
			// That entry stays refused without another wait, and the rest is still read.
			await expect(reader.read('loop.txt')).rejects.toThrow(UploadTooHeavyError);
			expect((await reader.read('ok.txt')).content).toBe('fine');
		} finally {
			clearInterval(timer);
			reader.close();
		}
	}, 30_000);

	it('ends a parser that allocates outside the heap', async () => {
		const reader = await openUploadReader(upload({ 'offheap.txt': 'x' }), 'export.zip', {
			entry: faulty,
			memoryBytes: 512 * 1024 ** 2,
			deadlineMs: 20_000
		});
		try {
			const before = process.memoryUsage.rss();
			const refused = await reader.read('offheap.txt').catch((error: unknown) => error);
			expect(refused).toBeInstanceOf(UploadTooHeavyError);
			// The memory limit ended it, long before the deadline.
			expect((refused as Error).message).not.toContain('deadline');
			expect(process.memoryUsage.rss() - before).toBeLessThan(256 * 1024 ** 2);
		} finally {
			reader.close();
		}
	}, 30_000);

	it('refuses an upload whose opening never ends', async () => {
		await expect(
			openUploadReader(new Uint8Array(1), 'hang.zip', { entry: faulty, deadlineMs: 2000 })
		).rejects.toThrow(UploadTooHeavyError);
	}, 30_000);

	it('reads what the reader in this process reads, and throws what it throws', async () => {
		const bytes = upload({
			'notes/page.html': '<table><tr><td></td><td style="a">A town</td></tr></table>',
			'characters/ada_1.json': JSON.stringify({
				entity: { id: 1, name: 'Ada', type_id: 1, entry: '<p>A smith.</p>' }
			}),
			'blank.txt': '   '
		});
		const here = ArchiveSourceReader.open(bytes);
		const there = await openUploadReader(bytes, 'export.zip');
		try {
			await here.prepare();
			for (const playbook of ['generic', 'kanka']) {
				const documents = await documentsForPlaybook(playbook, there);
				expect(documents).toEqual(await documentsForPlaybook(playbook, here));
				for (const { sourcePath } of documents) {
					expect(await there.read(sourcePath)).toEqual(await here.read(sourcePath));
				}
			}
			expect(there.kanka()?.document('characters/ada_1.json')).toEqual(
				here.kanka()?.document('characters/ada_1.json')
			);
			await expect(there.read('gone.txt')).rejects.toThrow(SourceNotFoundError);
		} finally {
			there.close();
		}
		await expect(openUploadReader(upload({ '../out.txt': 'x' }), 'export.zip')).rejects.toThrow(
			PathTraversalError
		);
	}, 30_000);

	it('does not hold a process that would not start against the entry asked for', async () => {
		// The script is named in the environment so that it can change between two starts.
		vi.stubEnv('UPLOAD_READER_ENTRY', faulty);
		const reader = await openUploadReader(upload({ 'ok.txt': 'fine' }), 'export.zip');
		try {
			const pid = Number((await reader.read('pid.txt')).content);
			process.kill(pid, 'SIGKILL');
			await expect.poll(() => alive(pid), { timeout: 5000 }).toBe(false);

			vi.stubEnv('UPLOAD_READER_ENTRY', fixture('gone.mjs'));
			const failed = await reader.read('ok.txt').catch((error: unknown) => error);
			expect(failed).toBeInstanceOf(UploadReaderStartError);
			expect(uploadRefusalReason(failed)).toBe('unavailable');
			expect(reader.takeFailure()).toBe(failed);
			expect(reader.takeFailure()).toBeUndefined();

			// One that starts and cannot open the upload again is ended, and is no refusal either.
			vi.stubEnv('UPLOAD_READER_ENTRY', fixture('refusing-reader.mjs'));
			const reopened = await reader.read('ok.txt').catch((error: unknown) => error);
			expect(reopened).toBeInstanceOf(UploadReaderStartError);
			const left = Number(/no room in (\d+)/.exec((reopened as Error).message)![1]);
			await expect.poll(() => alive(left), { timeout: 5000 }).toBe(false);

			vi.stubEnv('UPLOAD_READER_ENTRY', faulty);
			expect((await reader.read('ok.txt')).content).toBe('fine');
		} finally {
			vi.unstubAllEnvs();
			reader.close();
		}
	}, 30_000);

	it('ends a process that sends what is not a reply, and goes on', async () => {
		const reader = await openUploadReader(
			upload({ 'garbled.txt': 'x', 'ok.txt': 'fine' }),
			'export.zip',
			{ entry: faulty }
		);
		try {
			await expect(reader.read('garbled.txt')).rejects.toThrow(UploadReaderCrashedError);
			expect((await reader.read('ok.txt')).content).toBe('fine');
		} finally {
			reader.close();
		}
	}, 30_000);

	it('closes on abort, a reading under way included', async () => {
		const controller = new AbortController();
		const reader = await openUploadReader(upload({ 'loop.txt': 'x' }), 'export.zip', {
			entry: faulty,
			signal: controller.signal
		});
		const reading = reader.read('loop.txt');
		// Real time: the other process has to be inside the reading before it is aborted.
		setTimeout(() => controller.abort(), 200);
		await expect(reading).rejects.toThrow(UploadReaderClosedError);
	}, 30_000);

	it('holds three readers at a time, running imports included', async () => {
		const bytes = upload({ 'ok.txt': 'fine' });
		const held = [
			await openUploadReader(bytes, 'export.zip', { owner: 'ada', job: true }),
			await openUploadReader(bytes, 'export.zip', { owner: 'bo', job: true }),
			await openUploadReader(bytes, 'export.zip', { owner: 'ada' })
		];
		let opened = false;
		const fourth = openUploadReader(bytes, 'export.zip', { owner: 'cy' }).then((reader) => {
			opened = true;
			return reader;
		});
		await held[0]!.read('ok.txt');
		expect(opened).toBe(false);
		held[0]!.close();
		(await fourth).close();
		for (const reader of held) reader.close();
	}, 30_000);

	it('gives up a wait for a reader past its time, and takes none with no wait', async () => {
		const bytes = upload({ 'ok.txt': 'fine' });
		const held = [
			await openUploadReader(bytes, 'export.zip'),
			await openUploadReader(bytes, 'export.zip'),
			await openUploadReader(bytes, 'export.zip')
		];
		try {
			for (const waitMs of [0, 100]) {
				await expect(openUploadReader(bytes, 'export.zip', { waitMs })).rejects.toThrow(
					UploadReaderBusyError
				);
			}
			const waiting = openUploadReader(bytes, 'export.zip', { waitMs: 20_000 });
			held[0]!.close();
			(await waiting).close();
			(await openUploadReader(bytes, 'export.zip', { waitMs: 0 })).close();
		} finally {
			for (const reader of held) reader.close();
		}
	}, 30_000);

	it('holds one reader per owner at a time', async () => {
		const bytes = upload({ 'ok.txt': 'fine' });
		const first = await openUploadReader(bytes, 'export.zip', { owner: 'ada' });
		let opened = false;
		const second = openUploadReader(bytes, 'export.zip', { owner: 'ada' }).then((reader) => {
			opened = true;
			return reader;
		});
		const other = await openUploadReader(bytes, 'export.zip', { owner: 'bo' });
		other.close();
		expect(opened).toBe(false);
		first.close();
		(await second).close();
	}, 30_000);

	it('leaves no process behind when the server is killed', async () => {
		const server = spawn(process.execPath, [fixture('hanging-parent.mjs')], {
			stdio: ['ignore', 'pipe', 'inherit']
		});
		const pid = await new Promise<number>((resolve) => {
			server.stdout.on('data', (chunk: Buffer) => {
				const found = /hanging (\d+)/.exec(chunk.toString());
				if (found) resolve(Number(found[1]));
			});
		});
		expect(alive(pid)).toBe(true);
		server.kill('SIGKILL');
		await expect.poll(() => alive(pid), { timeout: 5000 }).toBe(false);
	}, 30_000);
});
