/**
 * LOR-1695, the web side: what a button's price is for this GM, and what a failed key says.
 */
import {
	chargeFor,
	ModelNotConfiguredError,
	OwnKeyError,
	priceForUser,
	resolveModel
} from '@canonry/ai';
import type { Db } from '@canonry/db';
import type { Locale } from '@canonry/lang';
import { messages } from '#lib/i18n/index.ts';
import { providerLabel } from '#lib/providers.ts';

/** The provider of the model a purpose runs on, or null when none is configured. */
export async function providerFor(conn: Db, purpose: 'cheap' | 'premium'): Promise<string | null> {
	try {
		return (await resolveModel(conn, purpose)).provider;
	} catch (err) {
		if (err instanceof ModelNotConfiguredError) return null;
		throw err;
	}
}

/** What a button says `operation` costs this user: nothing when their own key runs it. */
export async function priceShown(
	conn: Db,
	userId: string,
	operation: string,
	provider: string | null
): Promise<number> {
	if (provider === null) return (await chargeFor(conn, operation)).credits;
	return (await priceForUser(conn, userId, operation, provider)).credits;
}

/** The sentence a GM reads when a call on their key failed, or null for any other error. */
export function ownKeyMessage(locale: Locale, err: unknown): string | null {
	if (!(err instanceof OwnKeyError)) return null;
	const { provider, reason, status } = err;
	return messages(locale).settings.keys.callFailed(providerLabel(provider), reason, status);
}
