/**
 * Shared by the two MCP scripts (`mcp-oauth-flow.mjs`, `mcp-client-e2e.mjs`): a dev server on
 * `127.0.0.N` is served as `http://<name>.localhost:<port>`, because the MCP SDK refuses an
 * `http` endpoint that is not `localhost`, `*.localhost` or `127.0.0.1`, and Node would resolve
 * that name to 127.0.0.1 and not to the worktree's own address.
 */
import { request as httpRequest } from 'node:http';

/** `RESOLVE`'s `host=ip,host=ip` as a map. */
export function parseHostMap(value) {
	return new Map(
		value
			.split(',')
			.map((pair) => pair.split('=').map((part) => part.trim()))
			.filter(([host, address]) => host && address)
	);
}

/**
 * `fetch`, reaching a host in `hostMap` at its mapped address while keeping the name as the
 * Host header (Better Auth matches `/api/auth` against its base URL's origin, so the name has
 * to arrive intact; `fetch` will not let a script set Host, `node:http` will). The whole
 * response is read before it is returned, which is right for the JSON these scripts exchange.
 */
export function createMappedFetch(hostMap) {
	return function mappedFetch(input, init = {}) {
		const request = input instanceof Request ? input : undefined;
		const url = new URL(request ? request.url : String(input));
		if (!hostMap.has(url.hostname)) return fetch(input, init);
		const method = init.method ?? request?.method ?? 'GET';
		const headers = Object.fromEntries(new Headers(init.headers ?? request?.headers));
		const body = init.body === undefined ? undefined : String(init.body);
		if (body !== undefined && init.body instanceof URLSearchParams) {
			headers['content-type'] ??= 'application/x-www-form-urlencoded';
		}
		return new Promise((resolve, reject) => {
			const outgoing = httpRequest(
				{
					host: hostMap.get(url.hostname),
					port: url.port,
					path: `${url.pathname}${url.search}`,
					method,
					headers: { ...headers, host: url.host }
				},
				(incoming) => {
					const chunks = [];
					incoming.on('data', (chunk) => chunks.push(chunk));
					incoming.on('end', () =>
						resolve(
							new Response(
								[204, 304].includes(incoming.statusCode) ? null : Buffer.concat(chunks),
								{
									status: incoming.statusCode,
									headers: Object.entries(incoming.headers).flatMap(([name, value]) =>
										(Array.isArray(value) ? value : [value]).map((one) => [name, one])
									)
								}
							)
						)
					);
				}
			);
			outgoing.on('error', reject);
			outgoing.end(body);
		});
	};
}
