/**
 * LOR-1246: the network boundary Client ID Metadata Documents are fetched through.
 *
 * A client's `client_id` is a URL it chose, so fetching it is a request to an address an
 * unauthenticated stranger picked: the classic SSRF shape. `@better-auth/cimd` leaves the
 * transport to the application because the guarantees that matter cannot be added by
 * wrapping `fetch` (resolve the name once, then connect to what you checked, or a DNS
 * answer that changes between the check and the connection walks straight past it). The
 * Node transport it ships does the whole contract, and that is what production uses,
 * untouched:
 *
 * - the URL must be HTTPS, with no credentials or fragment, and is resolved exactly once;
 * - every address in the answer must be public-routable, and an RFC 6890 special-use one
 *   (loopback, private ranges, link-local, the cloud metadata address) refuses the request;
 * - the connection goes only to the addresses that were checked, with the original host as
 *   `Host`, TLS server name and certificate identity;
 * - a redirect is returned to the caller and never followed;
 * - a five second timeout, a 5 KB cap on the document, JSON media types only. The same
 *   transport fetches `jwks_uri`, which is limited to the client's own origin or a trusted
 *   one.
 *
 * Nothing in this repository weakens any of that for a real deployment. What this file adds
 * is one seam for a developer machine and a test, because a client being developed or tested
 * has no public HTTPS address: `CIMD_DEV_ROUTES`, a comma list of `host=http://127.0.0.1:port`
 * pairs, answers a document request for a host ending in `.test` (the TLD RFC 2606 reserves,
 * which can never resolve on the public internet) from that local server instead of from
 * DNS. It is refused outright outside the dev server, and only a `.test` name can be mapped,
 * so it cannot be used to point the provider at a real host or at a loopback address of its
 * own choosing.
 */
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';

export class CimdDevRoutesError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'CimdDevRoutesError';
	}
}

/** `host=http://127.0.0.1:port,other.test=http://127.0.0.1:port2` as a map keyed by host. */
export function parseCimdDevRoutes(value: string): Map<string, URL> {
	const routes = new Map<string, URL>();
	for (const entry of value.split(',')) {
		const trimmed = entry.trim();
		if (trimmed.length === 0) continue;
		const separator = trimmed.indexOf('=');
		const host = separator === -1 ? '' : trimmed.slice(0, separator).trim().toLowerCase();
		const target = separator === -1 ? '' : trimmed.slice(separator + 1).trim();
		if (!host.endsWith('.test') || host.includes('/') || host.includes(':')) {
			throw new CimdDevRoutesError(
				`CIMD_DEV_ROUTES entry "${trimmed}": the host before "=" must be a bare name ending in ".test"`
			);
		}
		let url: URL;
		try {
			url = new URL(target);
		} catch {
			throw new CimdDevRoutesError(
				`CIMD_DEV_ROUTES entry "${trimmed}": "${target}" is not an absolute URL`
			);
		}
		if (url.protocol !== 'http:' && url.protocol !== 'https:') {
			throw new CimdDevRoutesError(`CIMD_DEV_ROUTES entry "${trimmed}": use an http(s) URL`);
		}
		routes.set(host, url);
	}
	return routes;
}

export interface CimdTransportOptions {
	/** `CIMD_DEV_ROUTES`, when set. */
	devRoutes?: string;
	/** Whether this is the dev server. Anything else refuses `devRoutes`. */
	dev: boolean;
}

/**
 * The transport `cimd()` is given: Better Auth's Node transport, with the dev seam in front
 * of it when `CIMD_DEV_ROUTES` names a `.test` host.
 */
export function buildCimdTransport(options: CimdTransportOptions): ClientMetadataResourceFetch {
	const configured = options.devRoutes?.trim();
	if (!configured) return fetchClientMetadataResource;
	if (!options.dev) {
		throw new CimdDevRoutesError(
			'CIMD_DEV_ROUTES is set outside the dev server. It answers metadata requests from a ' +
				'local address instead of the public internet and is never accepted in a deployment: unset it.'
		);
	}
	const routes = parseCimdDevRoutes(configured);
	return (input, init) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		const target = routes.get(url.hostname.toLowerCase());
		if (!target) return fetchClientMetadataResource(input, init);
		const forwarded = new URL(`${url.pathname}${url.search}`, target);
		// `redirect: 'manual'` keeps the transport's own rule: a redirect is never followed.
		return fetch(forwarded, { ...init, redirect: 'manual' });
	};
}
