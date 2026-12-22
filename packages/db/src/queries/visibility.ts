// The one definition of "may players learn that this entry exists" (SPEC.md §10), for the
// players' wiki, a reveal and the read tools alike.
import { ne, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { EntityVisibility } from '../schema/enums.js';
import { revelation } from '../schema/players.js';

const GM_ONLY_VISIBILITY = 'gm_only' satisfies EntityVisibility;

/** #220: also what the GM route filters its own mention targets through for its editor preview,
 * so that list and the queries here cannot drift. */
export function isPubliclyVisible(visibility: EntityVisibility): boolean {
	return visibility !== GM_ONLY_VISIBILITY;
}

/** The SQL form of `isPubliclyVisible`, for any entry column: the one place a query says "not
 * `gm_only`". Used by every players' query and by `@canonry/tools`, so a read that must keep
 * GM-only entries from a non-GM cannot restate the literal. */
export function publiclyVisible(visibility: PgColumn): SQL<unknown> {
	return ne(visibility, GM_ONLY_VISIBILITY);
}

/** "The players have discovered this entry": a confirmed `entity` revelation exists. */
export function entityRevealedExists(entityId: SQLWrapper): SQL<boolean> {
	return sql<boolean>`exists (
		select 1 from ${revelation} rv
		where rv.entity_id = ${entityId} and rv.kind = 'entity' and rv.confirmed_at is not null
	)`;
}
