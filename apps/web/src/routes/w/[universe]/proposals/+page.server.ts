/**
 * RD8 (LOR-1595): `Da decidere`. The page lists what waits (`decisionQueue`) and reads one card;
 * every decision goes to the one endpoint (`review/[proposal]`), one proposal per request. The
 * only writes of its own are drafting, from the button that carries the price, and the GM's
 * answer about a link nobody has answered for (LOR-1895).
 *
 * `?item=` opens one proposal, `?plan=` a plan's first, `?import=` an import's.
 */
import { error, fail } from '@sveltejs/kit';
import {
	ClaimDerivedError,
	ClaimNotFoundError,
	setLinkMark,
	universeAccessBySlug
} from '@canonry/db';
import { priceShown, providerFor } from '#lib/server/own-key.ts';
import { db } from '#lib/server/db.ts';
import { decisionCard, priceOffers } from '#lib/server/decision-card.ts';
import { decisionQueue } from '#lib/server/decision-queue.ts';
import { draftForEntry, draftRefusal, savedEntriesOf } from '#lib/server/entry-review.ts';
import { messages } from '#lib/i18n/index.ts';
import { unansweredLinks } from '#lib/server/unanswered-links.ts';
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

	const [queue, draftPrice, unanswered] = await Promise.all([
		decisionQueue(conn, access.universe.id, {
			importJobId: openImportId,
			locale: locals.locale
		}),
		providerFor(conn, 'premium').then((provider) =>
			priceShown(conn, locals.user!.id, 'propagate.diff', provider)
		),
		unansweredLinks(conn, access.universe.id, locals.locale)
	]);
	// A link held on a new entry's card has no line of its own, so it is not what opens.
	const listed = queue.items.filter((row) => !row.within);
	const openId =
		item ??
		listed.find((row) => row.planId === planId && planId !== null)?.id ??
		listed.find((row) => row.importJobId === openImportId && openImportId !== null)?.id ??
		null;
	const firstId = openId ?? listed[0]?.id ?? null;
	// An address that names nothing this universe holds opens the list.
	const openCard = firstId
		? await priceOffers(
				conn,
				locals.user!.id,
				await decisionCard(conn, access.universe.id, firstId, locals.locale)
			)
		: null;

	return {
		universe: { slug: access.universe.slug, name: access.universe.name },
		queue,
		draftPrice,
		unanswered,
		openId: openCard && openId ? openId : null,
		openCard,
		openImportId: queue.jobs.some((job) => job.id === openImportId) ? openImportId : null,
		aiEnabled: access.universe.aiEnabled,
		address: `${access.universe.id}:${item}:${planId}:${openImportId}`
	};
};

export const actions: Actions = {
	/** RD9: drafts exactly the listed candidates, the ones the pressed button priced. */
	draft: async ({ request, params, locals }) => {
		const { conn, access, userId } = await loadAccess(locals, params.universe);
		const listed = new Set((await request.formData()).getAll('proposalId').map(String));
		let unchanged = 0;
		for (const entry of await savedEntriesOf(conn, access.universe.id, [...listed])) {
			const drafted = await draftForEntry(conn, {
				universeId: access.universe.id,
				entry,
				listed,
				userId,
				locale: locals.locale
			});
			unchanged += drafted.unchanged;
			if (drafted.refused) {
				const { status, message } = draftRefusal(drafted.refused, locals.locale);
				return fail(status, { draftError: message });
			}
		}
		return { drafted: true, unchanged };
	},

	/** LOR-1895: "Only you" or "Not secret" for the links shown, one or an entry's. */
	answerLinks: async ({ request, params, locals }) => {
		const { conn, access } = await loadAccess(locals, params.universe);
		const data = await request.formData();
		const entityId = asUuid(data.get('entityId'));
		const claimIds = data.getAll('claimId').flatMap((id) => asUuid(id) ?? []);
		const onlyYou = data.get('onlyYou');
		const refused = () =>
			fail(400, { answerError: messages(locals.locale).entry.errors.claimNotFound });
		if (!entityId || claimIds.length === 0 || (onlyYou !== 'true' && onlyYou !== 'false')) {
			return refused();
		}
		try {
			await setLinkMark(conn, {
				universeId: access.universe.id,
				entityId,
				claimIds,
				onlyYou: onlyYou === 'true'
			});
		} catch (err) {
			if (err instanceof ClaimNotFoundError || err instanceof ClaimDerivedError) return refused();
			throw err;
		}
		return { answered: claimIds };
	}
};
