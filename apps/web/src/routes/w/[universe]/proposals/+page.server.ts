/**
 * RD8 (LOR-1595): `Da decidere`. The page lists what waits (`decisionQueue`) and reads one card;
 * every decision goes to the one endpoint (`review/[proposal]`), one proposal per request. The
 * only write of its own is drafting, from the button that carries the price.
 *
 * `?item=` opens one proposal, `?plan=` a plan's first, `?import=` an import's.
 */
import { error, fail } from '@sveltejs/kit';
import { priceOf, universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { decisionCard } from '#lib/server/decision-card.ts';
import { decisionQueue } from '#lib/server/decision-queue.ts';
import { draftForEntry, draftRefusal, savedEntriesOf } from '#lib/server/entry-review.ts';
import { messages } from '#lib/i18n/index.ts';
import { requireProposalDecider } from '#lib/server/proposal-gate.ts';
import { asUuid } from '#lib/server/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

async function loadAccess(locals: App.Locals, universeSlug: string) {
	const t = messages(locals.locale).entry.errors;
	if (!locals.user) error(404, t.universeNotFound(universeSlug));
	const conn = db();
	const access = await universeAccessBySlug(conn, universeSlug, locals.user.id);
	if (!access) error(404, t.universeNotFound(universeSlug));
	return { conn, access, userId: locals.user.id };
}

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const { conn, access } = await loadAccess(locals, params.universe);
	const item = asUuid(url.searchParams.get('item'));
	const planId = asUuid(url.searchParams.get('plan'));
	const openImportId = asUuid(url.searchParams.get('import'));

	const [queue, draftPrice] = await Promise.all([
		decisionQueue(conn, access.universe.id, { importJobId: openImportId }),
		priceOf(conn, 'propagate.diff')
	]);
	const openId =
		item ??
		queue.items.find((row) => row.planId === planId && planId !== null)?.id ??
		queue.items.find((row) => row.importJobId === openImportId && openImportId !== null)?.id ??
		null;
	const firstId = openId ?? queue.items[0]?.id ?? null;
	// An address that names nothing this universe holds opens the list.
	const openCard = firstId
		? await decisionCard(conn, access.universe.id, firstId, locals.locale)
		: null;

	return {
		universe: { slug: access.universe.slug, name: access.universe.name },
		queue,
		draftPrice: draftPrice.credits,
		openId: openCard && openId ? openId : null,
		openCard,
		openImportId: queue.jobs.some((job) => job.id === openImportId) ? openImportId : null,
		canDecide: access.role !== 'viewer',
		aiEnabled: access.universe.aiEnabled,
		address: `${access.universe.id}:${item}:${planId}:${openImportId}`
	};
};

export const actions: Actions = {
	/** RD9: drafts exactly the listed candidates, the ones the pressed button priced. */
	draft: async ({ request, params, locals }) => {
		const { conn, access, userId } = await loadAccess(locals, params.universe);
		requireProposalDecider(access, locals.locale);
		const listed = new Set((await request.formData()).getAll('proposalId').map(String));
		for (const entry of await savedEntriesOf(conn, access.universe.id, [...listed])) {
			const refused = await draftForEntry(conn, {
				universeId: access.universe.id,
				entry,
				listed,
				userId,
				locale: locals.locale
			});
			if (refused) {
				const { status, message } = draftRefusal(refused, locals.locale);
				return fail(status, { draftError: message });
			}
		}
		return { drafted: true };
	}
};
