/**
 * LOR-1246: the network boundary Client ID Metadata Documents go through. What is asserted
 * is the SSRF contract against Better Auth's real Node transport, because that is what
 * production runs: an address a stranger's `client_id` names must not be connected to when it
 * is not public. IP literals are used throughout so the refusal happens before any DNS and no
 * test here depends on the network.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCimdTransport, CimdDevRoutesError, parseCimdDevRoutes } from './cimd-transport.js';

describe('the production transport', () => {
	const transport = buildCimdTransport({ dev: false });

	it.each([
		['loopback', 'https://127.0.0.1/client.json'],
		['IPv6 loopback', 'https://[::1]/client.json'],
		['a private range', 'https://10.0.0.5/client.json'],
		['the cloud metadata address', 'https://169.254.169.254/latest/meta-data'],
		['a private IPv4-mapped IPv6 address', 'https://[::ffff:192.168.1.1]/client.json']
	])('refuses %s without connecting', async (_name, url) => {
		await expect(transport(url, { headers: { accept: 'application/json' } })).rejects.toThrow();
	});

	it('refuses a URL that is not HTTPS', async () => {
		await expect(transport('http://93.184.216.34/client.json')).rejects.toThrow();
	});

	it('is Better Auth’s own transport, unwrapped, whatever CIMD_DEV_ROUTES holds when it is not the dev server', () => {
		expect(() =>
			buildCimdTransport({ dev: false, devRoutes: 'a.test=http://127.0.0.1:1' })
		).toThrow(CimdDevRoutesError);
		expect(buildCimdTransport({ dev: false, devRoutes: '  ' })).toBe(transport);
	});
});

describe('CIMD_DEV_ROUTES', () => {
	it('maps only bare .test hosts to an http(s) URL', () => {
		expect([
			...parseCimdDevRoutes('a.test=http://127.0.0.1:5000, B.test=https://localhost:6000')
		]).toEqual([
			['a.test', new URL('http://127.0.0.1:5000')],
			['b.test', new URL('https://localhost:6000')]
		]);
		for (const bad of [
			'example.com=http://127.0.0.1:1',
			'a.test:443=http://127.0.0.1:1',
			'localhost=http://127.0.0.1:1',
			'a.test=not-a-url',
			'a.test=ftp://127.0.0.1/',
			'a.test'
		]) {
			expect(() => parseCimdDevRoutes(bad), bad).toThrow(CimdDevRoutesError);
		}
	});

	describe('in the dev server', () => {
		let server: Server;
		let origin: string;
		const seen: string[] = [];

		beforeAll(async () => {
			server = createServer((request, response) => {
				seen.push(`${request.url} host=${request.headers.host}`);
				if (request.url === '/moved') {
					response.writeHead(302, { location: 'http://127.0.0.1:1/elsewhere' }).end();
					return;
				}
				response.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
			});
			await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
			origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		});

		afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

		it('answers a .test host from the local server and keeps the path', async () => {
			const transport = buildCimdTransport({ dev: true, devRoutes: `client.test=${origin}` });
			const response = await transport('https://client.test/path/client.json?v=1');
			expect(await response.json()).toEqual({ ok: true });
			expect(seen.at(-1)).toContain('/path/client.json?v=1');
		});

		it('does not follow a redirect', async () => {
			const transport = buildCimdTransport({ dev: true, devRoutes: `client.test=${origin}` });
			const response = await transport('https://client.test/moved');
			expect(response.status).toBe(302);
		});

		it('sends every other host to the real transport, which refuses a loopback address', async () => {
			const transport = buildCimdTransport({ dev: true, devRoutes: `client.test=${origin}` });
			await expect(transport('https://127.0.0.1/client.json')).rejects.toThrow();
		});
	});
});
