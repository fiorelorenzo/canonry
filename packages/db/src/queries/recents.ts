// LOR-2287: what a person opened lately in a world, for the sidebar. Every read and write names the
// person and the world, so one member's list is never another's.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entryVisit } from '../schema/entry-visit.js';
import { entityKindRootKey } from './entity-kinds.js';

/** How many are kept per person and world: more than a tall screen holds. */
export const RECENTS_KEPT = 30;

export interface RecentEntry {
	name: string;
	slug: string;
	/** The shipped kind it is drawn as. */
	kind: string;
}

interface Mine {
	userId: string;
	universeId: string;
}

/** Notes that `userId` opened the entry. An entry of another world, or none, is ignored. */
export async function recordVisit(db: Db, visit: Mine & { entityId: string }): Promise<void> {
	await db.execute(sql`
		insert into ${entryVisit} (user_id, entity_id, visited_at)
		select ${visit.userId}, ${entity.id}, now() from ${entity}
		where ${entity.id} = ${visit.entityId} and ${entity.universeId} = ${visit.universeId}
		on conflict (user_id, entity_id) do update set visited_at = excluded.visited_at
	`);
	const beyond = db
		.select({ entityId: entryVisit.entityId })
		.from(entryVisit)
		.innerJoin(entity, eq(entity.id, entryVisit.entityId))
		.where(and(eq(entryVisit.userId, visit.userId), eq(entity.universeId, visit.universeId)))
		.orderBy(desc(entryVisit.visitedAt))
		.offset(RECENTS_KEPT);
	await db
		.delete(entryVisit)
		.where(and(eq(entryVisit.userId, visit.userId), inArray(entryVisit.entityId, beyond)));
}

export async function recentEntries(db: Db, mine: Mine): Promise<RecentEntry[]> {
	return db
		.select({ name: entity.name, slug: entity.slug, kind: entityKindRootKey(entity.kindId) })
		.from(entryVisit)
		.innerJoin(entity, eq(entity.id, entryVisit.entityId))
		.where(and(eq(entryVisit.userId, mine.userId), eq(entity.universeId, mine.universeId)))
		.orderBy(desc(entryVisit.visitedAt))
		.limit(RECENTS_KEPT);
}
