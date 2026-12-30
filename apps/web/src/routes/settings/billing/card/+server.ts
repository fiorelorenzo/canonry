/** The card an upgrade would be charged to, for its confirmation (LOR-2182). */
import { error, json } from '@sveltejs/kit';
import { billing, paymentsConfigured } from '#lib/server/billing/subscription.ts';
import { env } from '#lib/server/runtime-env.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401);
	if (!paymentsConfigured(env)) return json({ card: null });
	try {
		return json({ card: await billing().savedCard(locals.user.id) });
	} catch (err) {
		// Not `card: null`, which the page takes to mean the account has none.
		console.error('billing: could not read the saved card:', err);
		error(502);
	}
};
