/**
 * LOR-1706: the production server gives each request its own time to arrive (`server/deadline.js`).
 * A real server and slow clients over loopback, with deadlines of a fraction of a second: the
 * clock is real because what is timed is a socket, which fake timers do not drive.
 */
import { once } from 'node:events';
import { createServer, request, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { limitRequestTime, type TimedRequest } from '../../../server/deadline.js';

const DEADLINE_MS = 200;
let server: Server;

beforeAll(async () => {
	server = createServer((incoming: TimedRequest, response) => {
		if (incoming.url === '/upload') incoming.extendDeadline!(10_000);
		let received = 0;
		incoming.on('data', (chunk: Buffer) => (received += chunk.length));
		incoming.on('end', () => response.end(String(received)));
	});
	limitRequestTime(server, DEADLINE_MS);
	const { promise, resolve } = Promise.withResolvers<void>();
	server.listen(0, '127.0.0.1', resolve);
	await promise;
});

afterAll(() => {
	server.closeAllConnections();
	server.close();
});

/** Posts ten bytes, the second five `waitMs` after the first: what the server read, or `closed`. */
function slowPost(path: string, waitMs: number): Promise<string> {
	const { promise, resolve } = Promise.withResolvers<string>();
	const client = request(
		{
			port: (server.address() as AddressInfo).port,
			host: '127.0.0.1',
			path,
			method: 'POST',
			headers: { 'content-length': '10' }
		},
		(response) => {
			let text = '';
			response.on('data', (chunk) => (text += chunk));
			response.on('end', () => resolve(text));
		}
	);
	client.on('error', () => resolve('closed'));
	client.write('12345');
	setTimeout(() => client.end('67890'), waitMs);
	return promise;
}

describe('a request’s time to arrive', () => {
	it('closes one with an Expect header nothing answers, which Node never hands on', async () => {
		const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
		let answer = '';
		socket.on('data', (chunk) => (answer += chunk));
		socket.write('POST / HTTP/1.1\r\nHost: x\r\nExpect: the-moon\r\nContent-Length: 10\r\n\r\n1');
		await once(socket, 'close');
		expect(answer).toContain('417');
	});
	it('closes one that is not all there in time', async () => {
		expect(await slowPost('/', DEADLINE_MS * 4)).toBe('closed');
		expect(await slowPost('/', 0)).toBe('10');
	});

	it('lets an upload the app extended take longer, and only that one', async () => {
		const [upload, other] = await Promise.all([
			slowPost('/upload', DEADLINE_MS * 4),
			slowPost('/', DEADLINE_MS * 4)
		]);
		expect(upload).toBe('10');
		expect(other).toBe('closed');
	});
});
