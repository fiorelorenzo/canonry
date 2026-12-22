/** Why a call that would have gone out on the GM's own key got no answer. */
export type OwnKeyReason =
	/** The provider refused the key or its account. */
	| 'rejected'
	/** The gateway served it on Canonry's credentials instead. */
	| 'ours'
	/** Nothing said whose key served it. The GM's provider may have billed it. */
	| 'unconfirmed'
	/** Not sent: an earlier call failed and the key has not been replaced or tested. */
	| 'quarantined'
	/** Not sent: an earlier call could not be confirmed and the key is waiting. */
	| 'held'
	/** Not sent: another call is still checking the key. */
	| 'busy'
	/** Not sent: too many refused calls today. */
	| 'paused';

export class OwnKeyError extends Error {
	constructor(
		readonly provider: string,
		readonly reason: OwnKeyReason,
		/** The provider's HTTP status, when there is one. */
		readonly status: number | null = null,
		/** What the refused call used, so its cost is recorded. */
		readonly usage?: { inputTokens: number; outputTokens: number }
	) {
		super(
			`The call with your ${provider} key got no answer (${reason}${status === null ? '' : `, HTTP ${status}`}). Nothing was charged to you.`
		);
		this.name = 'OwnKeyError';
	}
}

/** What a refused call used: Canonry may have paid for it, so its row records the cost. */
export function refusedUsage(error: unknown): { inputTokens?: number; outputTokens?: number } {
	return (error instanceof OwnKeyError && error.usage) || {};
}
