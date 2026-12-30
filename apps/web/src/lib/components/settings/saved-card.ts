/** The payment method an upgrade's confirmation names, read again on each opening (LOR-2186). */
export type SavedMethod = { brand: string; last4: string } | { link: true };

/** What an opening was told, and the account it was told about. */
export interface KnownMethod {
	account: string;
	method: SavedMethod;
}

/** What `url` says `account` has on file now; null when it says there is none, since a wrong
 * card named is worse than none. Only a read that fails leaves what an earlier opening of the
 * same account was told. */
export async function readSavedCard(
	url: string,
	account: string,
	known: KnownMethod | null,
	get: typeof fetch = fetch
): Promise<KnownMethod | null> {
	const kept = known?.account === account ? known : null;
	try {
		const response = await get(url);
		// Signed out: nothing is this reader's to be told.
		if (response.status === 401) return null;
		if (!response.ok) return kept;
		const { card } = (await response.json()) as { card: SavedMethod | null };
		return card ? { account, method: card } : null;
	} catch {
		return kept;
	}
}
