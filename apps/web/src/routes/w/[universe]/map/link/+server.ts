/**
 * LOR-1273, guardrail 3: what one line of the map stands on - every link between two entries,
 * each with its sentence, its chain or what its proposal showed.
 */
import { claimsBetween, eq, inArray, and, predicateWords, proposedLinks } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { normalizeEvidence } from '#lib/components/proposals/evidence.ts';
import { MENTION_KEY, type LinkDetail } from '#lib/map/link-detail.ts';
import { namings } from '#lib/server/entry-mentions.ts';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { memberUniverse } from '../_member.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, locals }) => {
	const universe = await memberUniverse(locals.user?.id, params.universe);
	const conn = db();
	const slugs = [url.searchParams.get('a') ?? '', url.searchParams.get('b') ?? ''];
	const ends = await conn
		.select({ id: entity.id, name: entity.name, slug: entity.slug })
		.from(entity)
		.where(and(eq(entity.universeId, universe.id), inArray(entity.slug, slugs)));
	if (ends.length !== 2) return Response.json({ links: [] });
	const [a, b] = ends as [(typeof ends)[number], (typeof ends)[number]];

	const [claims, allProposed] = await Promise.all([
		claimsBetween(conn, universe.id, a.id, b.id, locals.locale),
		proposedLinks(conn, universe.id)
	]);
	const proposed = allProposed.filter(
		(p) =>
			(p.subjectEntityId === a.id && p.objectEntityId === b.id) ||
			(p.subjectEntityId === b.id && p.objectEntityId === a.id)
	);
	const words = await predicateWords(
		conn,
		[...claims.map((c) => c.claim.predicateId), ...proposed.map((p) => p.predicateId)],
		locals.locale
	);
	const named = (id: string) => (id === a.id ? a : b);
	const said = (subjectId: string, predicateId: string, objectId: string) => ({
		subject: named(subjectId),
		object: named(objectId),
		key: words.get(predicateId)!.key,
		label: words.get(predicateId)!.label
	});

	const links: LinkDetail[] = [
		...claims.map(({ claim, sentence, proposal, chain }) => ({
			...said(claim.subjectEntityId, claim.predicateId, claim.objectEntityId!),
			id: claim.id,
			style: claim.sourceKind === 'derived' ? ('derived' as const) : ('written' as const),
			sourceKind: claim.sourceKind,
			byModel: false,
			from: claim.validFrom,
			to: claim.validTo,
			validLabel: claim.validLabel,
			sentence,
			evidence: proposal ? normalizeEvidence(proposal.trigger, proposal.evidence) : null,
			chain
		})),
		...proposed.map((p) => ({
			...said(p.subjectEntityId, p.predicateId, p.objectEntityId),
			id: p.id,
			style: 'proposed' as const,
			sourceKind: null,
			byModel: p.byModel,
			from: p.validFrom,
			to: p.validTo,
			validLabel: null,
			sentence: null,
			evidence: normalizeEvidence(p.trigger, p.evidence),
			chain: null
		}))
	];
	if (links.length === 0) {
		// A line that is only a name in a text: the sentence that says it (guardrail 3).
		const label = messages(locals.locale).entry.page.names;
		for (const { from, to, sentence } of await namings(conn, universe.id, new Set([a.id, b.id]))) {
			links.push({
				id: `${from} ${to}`,
				subject: named(from),
				object: named(to),
				key: MENTION_KEY,
				label,
				style: 'derived',
				sourceKind: null,
				byModel: false,
				from: null,
				to: null,
				validLabel: null,
				sentence: sentence ? { entry: named(from), text: sentence } : null,
				evidence: null,
				chain: null
			});
		}
	}
	return Response.json({ links });
};
