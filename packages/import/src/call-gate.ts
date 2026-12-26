/**
 * LOR-1998: what one job's model calls share when a provider refuses them for coming too fast.
 * A 429 that outlasts the SDK's own retries costs a wait and the calls made at once, not the
 * document it fell on.
 */

/** The waits before a refused call is sent again; after the last, the refusal stands. */
const RATE_LIMIT_WAITS_MS = [5_000, 15_000, 30_000, 60_000, 60_000] as const;

export function isRateLimit(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	const { statusCode, lastError } = error as { statusCode?: unknown; lastError?: unknown };
	// The SDK wraps the refusal it gave up on in a `RetryError`.
	return statusCode === 429 || (lastError !== undefined && isRateLimit(lastError));
}

/** At most `most` calls out. A refusal drops that to one and holds every call for a while;
 * calls that succeed bring it back one at a time. */
export class CallGate {
	private limit: number;
	private out = 0;
	private succeeded = 0;
	private heldUntil = 0;
	private readonly waiting = new Set<() => void>();

	constructor(
		private readonly most: number,
		private readonly waits: readonly number[] = RATE_LIMIT_WAITS_MS
	) {
		this.limit = most;
	}

	async call<T>(send: () => Promise<T>, signal: AbortSignal): Promise<T> {
		for (let refused = 0; ; refused++) {
			await this.enter(signal);
			try {
				const result = await send();
				if (this.limit < this.most && ++this.succeeded >= this.limit) {
					this.limit++;
					this.succeeded = 0;
				}
				return result;
			} catch (error) {
				const wait = this.waits[refused];
				if (wait === undefined || signal.aborted || !isRateLimit(error)) throw error;
				this.limit = 1;
				this.succeeded = 0;
				this.heldUntil = Math.max(this.heldUntil, Date.now() + wait);
			} finally {
				this.out--;
				for (const wake of this.waiting) wake();
			}
		}
	}

	/** Takes a place, once there is one and no refusal is being waited out. A call that waits
	 * for neither goes on to `send`, which reads the signal itself. */
	private async enter(signal: AbortSignal): Promise<void> {
		for (;;) {
			const held = this.heldUntil - Date.now();
			if (held <= 0 && this.out < this.limit) {
				this.out++;
				return;
			}
			// A signal that aborted before this wait will not say so again.
			signal.throwIfAborted();
			let wake = (): void => {};
			let timer: ReturnType<typeof setTimeout> | undefined;
			await new Promise<void>((resolve) => {
				wake = resolve;
				this.waiting.add(wake);
				signal.addEventListener('abort', wake, { once: true });
				if (held > 0) timer = setTimeout(wake, held);
			});
			clearTimeout(timer);
			this.waiting.delete(wake);
			signal.removeEventListener('abort', wake);
			signal.throwIfAborted();
		}
	}
}
