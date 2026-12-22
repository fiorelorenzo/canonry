/**
 * Runs `readEntry` as `@canonry/eval`'s `ReadingDetector` (LOR-1299, LOR-1310): a case's world is
 * written to the database, its entry saved and read, and the claims and new names read back. The
 * universe is deleted afterwards. The test scripts the model; `@canonry/bench` passes the real one.
 */
import { and, eq, readEntityCreatePatch, saveEntityBody, type Db } from '@canonry/db';
import {
	claim,
	entity,
	proposal,
	relationType,
	revision,
	SHIPPED_ENTITY_KIND_ID,
	universe
} from '@canonry/db/schema';
import type { ReadingCase, ReadingDetector, ReadingWorld } from '@canonry/eval';
import { randomUUID } from 'node:crypto';
import type { GatewayWrapper, ModelFactory } from './models.js';
import { readEntry } from './reading.js';

export function pipelineReadingDetector(input: {
	db: Db;
	/** Who owns the universes and is recorded on the model calls. */
	userId: string;
	modelFactory: (world: ReadingWorld, entry: ReadingCase) => ModelFactory;
	gateway: GatewayWrapper;
}): ReadingDetector {
	const { db, userId, gateway } = input;
	return async ({ world, entry }) => {
		const [made] = await db
			.insert(universe)
			.values({
				name: world.name,
				slug: `reading-eval-${randomUUID()}`,
				ownerUserId: userId,
				kind: 'homebrew'
			})
			.returning({ id: universe.id });
		const universeId = made!.id;
		try {
			const rows = await db
				.insert(entity)
				.values(
					world.entities.map((e) => ({
						universeId,
						kindId: SHIPPED_ENTITY_KIND_ID[e.kind],
						name: e.name,
						slug: e.slug,
						aliases: (e.aliases ?? []).map((text) => ({ text, language: null }))
					}))
				)
				.returning();
			const names = new Map(rows.map((row) => [row.id, row.name]));
			const self = world.entities.find((e) => e.slug === entry.entry)!;
			const target = rows.find((row) => row.name === self.name)!;
			await saveEntityBody(db, {
				universeId,
				entityId: target.id,
				entityName: target.name,
				entityAliases: target.aliases,
				authorUserId: userId,
				body: entry.body,
				current: { language: null, languageSource: 'detected' }
			});
			await readEntry({
				db,
				userId,
				universeId,
				entityId: target.id,
				// The GM of a world written in both speaks Italian to the app.
				locale: world.locale === 'en' ? 'en' : 'it',
				modelFactory: input.modelFactory(world, entry),
				gateway
			});

			const claims = await db
				.select({
					subject: claim.subjectEntityId,
					predicate: relationType.key,
					object: claim.objectEntityId,
					literal: claim.objectLiteral,
					start: claim.spanStart,
					end: claim.spanEnd,
					body: revision.body
				})
				.from(claim)
				.innerJoin(relationType, eq(relationType.id, claim.predicateId))
				.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
				.where(
					and(
						eq(claim.universeId, universeId),
						eq(claim.sourceKind, 'reading'),
						eq(claim.status, 'active')
					)
				);
			const drafts = await db
				.select({ patch: proposal.patch })
				.from(proposal)
				.where(and(eq(proposal.universeId, universeId), eq(proposal.kind, 'draft_entity')));
			// A reading writes into no entry and creates none.
			const after = await db.select().from(entity).where(eq(entity.universeId, universeId));
			if (
				after.length !== world.entities.length ||
				after.find((e) => e.id === target.id)!.body !== entry.body
			) {
				throw new Error(`${world.id}/${entry.id}: the reading wrote into canon`);
			}

			return {
				readings: claims.map((row) => ({
					subject: names.get(row.subject)!,
					predicate: row.predicate,
					object: row.object ? names.get(row.object)! : String(row.literal!.value),
					sentence: row.body.slice(row.start!, row.end!)
				})),
				drafts: drafts.map((row) => readEntityCreatePatch(row.patch).name)
			};
		} finally {
			await db.delete(universe).where(eq(universe.id, universeId));
		}
	};
}
