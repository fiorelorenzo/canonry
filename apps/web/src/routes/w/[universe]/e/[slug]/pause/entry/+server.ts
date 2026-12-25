/**
 * LOR-1257: the GM's one click on a new name. Files the draft for that name, with the kind picked
 * and the sentence it is in, and hands back its id: the page accepts it through the review's own
 * accept, so what follows an accept, and the undo, are the same as for any other.
 */
import { error, json } from '@sveltejs/kit';
import { draftNamedEntry, listEntityKindsForUniverse } from '@canonry/db';
import { TYPED_NAME_RATIONALE } from '@canonry/copilot';
import { loadPausedEntry } from '../_context.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals, request }) => {
	const { conn, world, current } = await loadPausedEntry(locals, params.universe, params.slug);

	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const name = typeof body?.name === 'string' ? body.name.trim() : '';
	const sentence = typeof body?.sentence === 'string' ? body.sentence.trim() : '';
	if (!name || name.length > 200 || sentence.length > 2000 || !sentence.includes(name)) {
		error(400, 'A name and the sentence that holds it are expected');
	}
	const kinds = await listEntityKindsForUniverse(conn, world.id);
	const kind = kinds.find((row) => row.key === body?.kind)?.key;
	if (!kind) error(400, 'A kind of this world is expected');

	const proposalId = await draftNamedEntry(conn, {
		universeId: world.id,
		entityId: current.id,
		entityName: current.name,
		sentence,
		name,
		kind,
		rationale: TYPED_NAME_RATIONALE[locals.locale](current.name),
		locale: locals.locale
	});
	return json({ proposalId });
};
