/** What a refused request is told to a person: the route's own sentence, and `fallback` for an
 * answer that has none (a crash, a proxy's page), never the response itself. */
export async function refusalSentence(res: Response, fallback: string): Promise<string> {
	if (res.status === 500) return fallback;
	const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
	return typeof body?.message === 'string' && body.message ? body.message : fallback;
}
