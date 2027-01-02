import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { keepFonts } from '../server/fonts.js';

let server: Server;
let base: string;

beforeAll(async () => {
	const fonts = mkdtempSync(join(tmpdir(), 'fonts-'));
	writeFileSync(join(fonts, 'inter.woff2'), '');
	server = createServer((request, response) => {
		response.writeHead(request.url?.includes('inter') ? 200 : 404).end();
	});
	keepFonts(server, fonts);
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());

describe('how long a face is kept', () => {
	it('is a month for one that is there', async () => {
		const answer = await fetch(`${base}/fonts/inter.woff2?v=1`);
		expect(answer.headers.get('cache-control')).toBe('public, max-age=2592000');
	});

	it('is nothing for one that is not, which may be there after the next deploy', async () => {
		const answer = await fetch(`${base}/fonts/gone.woff2`);
		expect(answer.headers.get('cache-control')).toBeNull();
	});
});
