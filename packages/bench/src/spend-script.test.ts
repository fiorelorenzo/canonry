/** A script's start with the catalogue out of reach: with a key that can spend, it does not. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { capScript } from './spend.js';

vi.mock('./models/catalogue.js', () => ({
	loadCatalogue: async () => {
		throw new Error('gateway model list refused: 503');
	}
}));

let dir: string;
beforeAll(() => {
	dir = mkdtempSync(path.join(tmpdir(), 'bench-script-'));
	vi.stubEnv('BENCH_STATE_DIR', dir);
});
afterAll(() => {
	vi.unstubAllEnvs();
	rmSync(dir, { recursive: true, force: true });
});

describe('a script with no catalogue', () => {
	it('does not start with a live key', async () => {
		vi.stubEnv('AI_GATEWAY_API_KEY', 'test-key');
		await expect(capScript('sweep')).rejects.toThrow(/catalogue could not be read.*503/);
	});
});
