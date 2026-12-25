/**
 * The GM half of the mention preview (#364): the card a `[[Mention]]` opens on hover or on
 * focus inside `/w/**` prose. Gated exactly like every other route under this universe, by
 * session plus membership, and 404ing with the same message whether the universe is somebody
 * else's or the slug is nobody's.
 *
 * No visibility filter here, deliberately, and that is the difference between this file and
 * its `/p/**` twin: a GM with access reads `gm_only` entries on the page already, so hiding
 * one from a preview would only make the preview lie about the wiki it sits in. What this
 * does share with the public endpoint is the excerpt: `mentionPreviewExcerpt` runs
 * `stripSecretsForPlayers` on both surfaces, so a fenced sentence never reaches a floating
 * card even here. See that function's own comment for why the GM side strips too.
 *
 * S6 (#411): `coverId` is `entity.coverAssetId` passed straight through, for the same
 * reason the excerpt carries no filter - this is the GM's own surface, and `/p/<slug>`'s
 * own doc comment already covers guardrail 6 for the picture this entity is showing
 * players. Undefined rather than null when there is none, so an entry with no cover
 * answers exactly as it did before this field existed.
 */
import { error } from '@sveltejs/kit';
import { entityWithKindBySlug, mediaAssetsForEntity, universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { kindDisplay } from '#lib/server/kinds.ts';
import { mentionPreviewExcerpt } from '#lib/markdown.ts';
import type { MentionPreviewData } from '#lib/mentionPreview.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, url }) => {
	if (!locals.user) error(404, `no universe called "${params.universe}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, `no universe called "${params.universe}"`);

	const row = await entityWithKindBySlug(conn, access.universe.id, params.slug);
	if (!row) error(404, `no entry named "${params.slug}"`);

	// LOR-1796: on a screen the players can see, a GM-only entry is named and says nothing, and
	// a picture only the GM may see stays off.
	const atTable = url.searchParams.has('table');
	const quiet = atTable && row.visibility === 'gm_only';
	const coverKept =
		atTable &&
		(quiet ||
			(await mediaAssetsForEntity(conn, row.id)).some(
				(asset) => asset.id === row.coverAssetId && asset.gmOnly
			));
	return Response.json({
		name: row.name,
		...(await kindDisplay(conn, access.universe.id, row.type, locals.locale)),
		// Never `'gap'`: a revelation is something players do or do not have, and on this
		// surface there is no such thing. An entry with nothing written in it comes back with
		// an empty excerpt and the card says so.
		status: 'full',
		excerpt: quiet ? '' : mentionPreviewExcerpt(row.body),
		coverId: coverKept ? undefined : (row.coverAssetId ?? undefined)
	} satisfies MentionPreviewData);
};
