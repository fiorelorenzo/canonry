/**
 * Every write from the table screen. A device at a table loses its network, so a request that
 * never reached the server is an answer of its own, not an exception: no button waits for it
 * forever and nothing typed is thrown away (LOR-2253).
 */
export type WriteResult =
	| { ok: true; response: Response }
	/** The server was not reached. */
	| { ok: false; offline: true }
	| { ok: false; offline: false; status: number; message: string | null };

/** Long enough for a slow write, short enough that a dead network does not hold a button. */
const WRITE_TIMEOUT_MS = 20_000;

export async function tableWrite(
	url: string,
	body: unknown,
	fetcher: typeof fetch = fetch
): Promise<WriteResult> {
	let response: Response;
	try {
		response = await fetcher(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(WRITE_TIMEOUT_MS)
		});
	} catch {
		return { ok: false, offline: true };
	}
	if (response.ok) return { ok: true, response };
	const refused = (await response.json().catch(() => null)) as { message?: string } | null;
	return { ok: false, offline: false, status: response.status, message: refused?.message ?? null };
}

/** Whether the server answers now. The browser says "online" for a network that leads nowhere,
 * and a page reloaded then ends up as the browser's own error page. */
export async function reachable(fetcher: typeof fetch = fetch): Promise<boolean> {
	try {
		const answer = await fetcher('/healthz', {
			cache: 'no-store',
			signal: AbortSignal.timeout(WRITE_TIMEOUT_MS)
		});
		return answer.ok;
	} catch {
		return false;
	}
}
