/**
 * How often one address, or one account, may try an account form (LOR-1973). Better Auth's own
 * limit sits in front of `/api/auth/*`; the forms call it in process, behind that limit.
 *
 * Kept in memory: the app is one process, and what a restart forgets is minutes. An account's
 * limit counts attempts and never says whether the account exists. It is looser than an
 * address's, because whoever knows an address could otherwise lock its owner out.
 */
import { createHash } from 'node:crypto';
import { isIPv6 } from 'node:net';
import type { RequestEvent } from '@sveltejs/kit';

interface Limit {
	max: number;
	seconds: number;
}

export const ATTEMPT_LIMITS = {
	signIn: { address: { max: 20, seconds: 600 }, account: { max: 40, seconds: 600 } },
	signUp: { address: { max: 10, seconds: 3600 } },
	requestReset: { address: { max: 10, seconds: 3600 }, account: { max: 3, seconds: 900 } },
	/** The current password, asked of somebody signed in: their session may not be theirs. */
	confirmPassword: { address: { max: 20, seconds: 600 }, account: { max: 10, seconds: 600 } }
} satisfies Record<string, { address: Limit; account?: Limit }>;

/** Past this many addresses the oldest windows are forgotten first. */
const MAX_WINDOWS = 50_000;

const windows = new Map<string, { count: number; endsAt: number }>();

/** `what` is hashed: a caller chooses it, at any length, and a key is kept for its window. */
function take(rule: string, what: string, limit: Limit, now: number): boolean {
	const key = createHash('sha256').update(`${rule} ${what}`).digest('base64');
	const open = windows.get(key);
	if (open && open.endsAt > now) {
		open.count += 1;
		return open.count <= limit.max;
	}
	windows.delete(key);
	if (windows.size >= MAX_WINDOWS) {
		for (const [old, { endsAt }] of windows) {
			if (endsAt > now && windows.size < MAX_WINDOWS) break;
			windows.delete(old);
		}
	}
	windows.set(key, { count: 1, endsAt: now + limit.seconds * 1000 });
	return true;
}

/**
 * The last hop's word, which is our own proxy's: whatever a client sent comes before it. An IPv6
 * client holds a whole /64, so that is what is counted.
 */
function addressOf(event: Pick<RequestEvent, 'request' | 'getClientAddress'>): string {
	const forwarded = event.request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
	const address = forwarded || event.getClientAddress();
	if (!isIPv6(address) || address.includes('.')) return address;
	const [head = '', tail] = address.split('::');
	const groups = head === '' ? [] : head.split(':');
	if (tail !== undefined) {
		const rest = tail === '' ? [] : tail.split(':');
		while (groups.length + rest.length < 8) groups.push('0');
		groups.push(...rest);
	}
	return groups
		.slice(0, 4)
		.map((group) => Number.parseInt(group, 16).toString(16))
		.join(':');
}

/** Whether this attempt may go on. Every call counts as one. `account` is an email or a user id. */
export function mayAttempt(
	event: Pick<RequestEvent, 'request' | 'getClientAddress'>,
	form: keyof typeof ATTEMPT_LIMITS,
	account: string,
	now = Date.now()
): boolean {
	const limits: { address: Limit; account?: Limit } = ATTEMPT_LIMITS[form];
	if (!take(`${form} address`, addressOf(event), limits.address, now)) return false;
	return !limits.account || take(`${form} account`, account.toLowerCase(), limits.account, now);
}
