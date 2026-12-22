/**
 * How long a request's body has to arrive (LOR-1706). Node has one figure for a whole server,
 * five minutes by default, which a large upload on a slow line outlasts; here each request has
 * its own, so the app can give more to an upload it has accepted and to nothing else. Plain
 * JavaScript, because the production entry runs it as it is. Headers are still held to the
 * server's `headersTimeout`.
 */

/** Node's own default, which every request keeps unless the app extends it. */
export const REQUEST_DEADLINE_MS = 5 * 60_000;

/**
 * @typedef {import('node:http').IncomingMessage & { extendDeadline?: (ms: number) => void }} TimedRequest
 */

/**
 * Closes a connection whose request body is not all there in `deadlineMs`, or in what
 * `request.extendDeadline(ms)` asked for since.
 *
 * @param {import('node:http').Server} server
 * @param {number} [deadlineMs]
 */
export function limitRequestTime(server, deadlineMs = REQUEST_DEADLINE_MS) {
	server.requestTimeout = 0;
	// Node answers an `Expect` it does not know without emitting `request`, so nothing below
	// would time it: the connection is closed with the answer.
	server.on('checkExpectation', (_request, response) => {
		response.writeHead(417, { connection: 'close' }).end();
	});
	server.prependListener(
		'request',
		/** @param {TimedRequest} request */ (request) => {
			// One with no body has arrived already.
			const { 'content-length': length, 'transfer-encoding': encoding } = request.headers;
			if (!encoding && !Number(length)) return;
			/** @type {NodeJS.Timeout | undefined} */
			let timer;
			/** @param {number} ms */
			const allow = (ms) => {
				clearTimeout(timer);
				timer = setTimeout(() => {
					if (!request.complete) request.socket.destroy();
				}, ms).unref();
			};
			allow(deadlineMs);
			request.once('end', () => clearTimeout(timer));
			request.once('close', () => clearTimeout(timer));
			request.extendDeadline = allow;
		}
	);
}
