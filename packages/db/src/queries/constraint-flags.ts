import {
	CONTAINMENT_PREDICATE_KEY,
	STATUS_PREDICATE_KEY,
	findConstraintFlags,
	ONE_HOLDER_PREDICATE_KEYS,
	renderFlagReason,
	type ConstraintClaim,
	type ConstraintPredicate,
	type FlagClaimEvidence,
	type FlagClaimSource,
	type RawFlag,
	type RuleFlagEvidence
} from '@canonry/canon';
import { and, eq, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { buildEntityKindIndex, entityKind } from '../schema/entity-kind.js';
import { entity } from '../schema/entity.js';
import { proposal } from '../schema/proposal.js';
import { relationType } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import { entityKindsForUniverse } from './entity-kinds.js';
import { lockDerivation } from './derived-claims.js';

// LOR-1306 (decisions B90 to B99), design "The rule engine": the one writer of constraint flags.
// `@canonry/canon` decides which claims do not add up (`findConstraintFlags`, pure); this reads a
// universe's claims into it, quotes the claims it names and writes the difference as `flag`
// proposals of trigger `rules`, the same surface the model audit's flags are on, so a GM
// dismisses one the same way (`rejectProposal`).
//
// A flag is a function of the claims, like a derived claim, and is brought up to date the same
// way: by every writer of claims, inside its own transaction, after `refreshDerivedClaims` (which
// calls this at its end, so each writer that derives also flags) and, for the one writer that
// derives nothing, a value claim, by itself. The lock order is the derivation lock first, taken
// before the writer's first write.
//
// What a run does to the flags stored for the entries it judged:
//   - a flag the rules raise that is not stored is written, `pending`;
//   - a pending flag the rules no longer raise is `superseded` (neither dismissed nor accepted: it
//     went away because a claim changed, which is not the GM's decision and not a rejection);
//   - a dismissed flag stays dismissed while the rules raise the same one (`flag_key`), and is
//     left alone when they do not;
//   - a pending flag that is still raised is written again only if what it quotes has changed (a
//     name, an interval), so it keeps its id and its place in the queue.
// A claim that moves a flag's key (a different overlap) is a different question and raises a new
// flag, which the GM may already have answered once in another form: that is on purpose.

export type ConstraintFlagsDb = Pick<Db, 'transaction'>;

export interface RefreshConstraintFlagsResult {
	raised: number;
	resolved: number;
	updated: number;
	/** The flags the rules raise over the entries judged, dismissed ones included. */
	raising: number;
}

const LIST_LIMIT = 5000;

/** `JSON.stringify` with the keys in order, so two values that mean the same compare equal after a
 * round trip through `jsonb`, which keeps keys in its own order. */
function stable(value: unknown): string {
	return JSON.stringify(value, (_key, v: unknown) =>
		v !== null && typeof v === 'object' && !Array.isArray(v)
			? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
			: v
	);
}

/**
 * Brings the constraint flags of the entries around `scope.entityIds` (or, without it, of the
 * whole universe) to what the rules raise over the claims there now. Pass the entries a write
 * touched, as `refreshDerivedClaims` is told them: the two ends of every claim it added, removed,
 * retracted or moved in time, and the subject of a value claim. A change to a predicate's
 * characteristics or a merge has no such list: omit the scope.
 *
 * Call it inside the transaction that wrote the claims, after `lockDerivation` and, when the writer
 * derives, after `refreshDerivedClaims`, which does it for its own scope.
 */
export async function refreshConstraintFlags(
	db: ConstraintFlagsDb,
	universeId: string,
	scope?: { entityIds: readonly string[] }
): Promise<RefreshConstraintFlagsResult> {
	if (scope && scope.entityIds.length === 0) {
		return { raised: 0, resolved: 0, updated: 0, raising: 0 };
	}
	return db.transaction(async (tx) => {
		await lockDerivation(tx, universeId);

		const predicateRows = await tx
			.select()
			.from(relationType)
			.where(or(isNull(relationType.universeId), eq(relationType.universeId, universeId)));
		const predicates: ConstraintPredicate[] = predicateRows.map((row) => ({
			id: row.id,
			key: row.key,
			objectKind: row.objectKind,
			valueType: row.valueType,
			functional: row.functional,
			temporal: row.temporal,
			allowedFrom: row.allowedFrom,
			allowedTo: row.allowedTo
		}));
		const predicateById = new Map(predicateRows.map((row) => [row.id, row]));
		const containmentIds = predicateRows
			.filter((row) => row.key === CONTAINMENT_PREDICATE_KEY)
			.map((row) => row.id);

		const subjectEntity = alias(entity, 'flag_subject');
		const objectEntity = alias(entity, 'flag_object');
		const subjectKind = alias(entityKind, 'flag_subject_kind');
		const objectKind = alias(entityKind, 'flag_object_kind');
		// A claim read with the kinds of its two ends. A derived claim is read for one thing, whether one
		// place is part of another, so the derived claims of any other predicate (every inverse and
		// every symmetric one of a big world) are never read: no rule judges them and none looks at them.
		const readable = (...also: (SQL | undefined)[]) =>
			tx
				.select({
					id: claim.id,
					predicateId: claim.predicateId,
					subjectId: claim.subjectEntityId,
					objectId: claim.objectEntityId,
					literal: claim.objectLiteral,
					sourceKind: claim.sourceKind,
					validFrom: claim.validFrom,
					validTo: claim.validTo,
					subjectKind: subjectKind.key,
					objectKind: objectKind.key
				})
				.from(claim)
				.innerJoin(subjectEntity, eq(subjectEntity.id, claim.subjectEntityId))
				.innerJoin(subjectKind, eq(subjectKind.id, subjectEntity.kindId))
				.leftJoin(objectEntity, eq(objectEntity.id, claim.objectEntityId))
				.leftJoin(objectKind, eq(objectKind.id, objectEntity.kindId))
				.where(
					and(
						eq(claim.universeId, universeId),
						eq(claim.status, 'active'),
						containmentIds.length > 0
							? or(ne(claim.sourceKind, 'derived'), inArray(claim.predicateId, containmentIds))
							: ne(claim.sourceKind, 'derived'),
						...also
					)
				);
		const containment =
			containmentIds.length > 0 ? inArray(claim.predicateId, containmentIds) : sql`false`;
		const inBatches = async <T>(
			ids: readonly string[],
			read: (batch: string[]) => Promise<T[]>
		): Promise<T[]> => {
			const out: T[] = [];
			for (let at = 0; at < ids.length; at += LIST_LIMIT) {
				out.push(...(await read(ids.slice(at, at + LIST_LIMIT))));
			}
			return out;
		};

		const subjectsPointingAt = async (touched: string[]): Promise<string[]> => {
			const found = await tx
				.selectDistinct({ id: claim.subjectEntityId })
				.from(claim)
				.where(
					and(
						eq(claim.universeId, universeId),
						eq(claim.status, 'active'),
						ne(claim.sourceKind, 'derived'),
						inArray(claim.objectEntityId, touched)
					)
				);
			return found.map((row) => row.id);
		};

		const idsOf = (keys: readonly string[]) =>
			predicateRows.filter((row) => keys.includes(row.key)).map((row) => row.id);
		const holderIds = idsOf(ONE_HOLDER_PREDICATE_KEYS);
		const statusIds = idsOf([STATUS_PREDICATE_KEY]);
		/** The groups a touched entry commands (LOR-2172), which the rules judge with it. */
		const groupsHeldBy = async (touched: string[]): Promise<string[]> => {
			if (holderIds.length === 0) return [];
			const found = await tx
				.selectDistinct({ id: claim.objectEntityId })
				.from(claim)
				.where(
					and(
						eq(claim.universeId, universeId),
						eq(claim.status, 'active'),
						ne(claim.sourceKind, 'derived'),
						inArray(claim.predicateId, holderIds),
						inArray(claim.subjectEntityId, touched)
					)
				);
			return found.flatMap((row) => (row.id === null ? [] : [row.id]));
		};

		type ReadRow = Awaited<ReturnType<typeof readable>>[number];
		let rows: ReadRow[];
		if (!scope || scope.entityIds.length > LIST_LIMIT) {
			rows = await readable();
		} else {
			// Only what the rules will look at for the entries judged. The entries a write touched are
			// judged, and so are the ones whose stated claims point at them. Of those, every stated claim
			// that has one of them at either end is read (their values, what they take part in, what they
			// say they are). And of the values a one-valued predicate gives an entry twice, the claims
			// of containment of any source, since two places one of which is part of the other are one
			// answer. A derived claim of anything else, and one between two places no entry compares, is
			// never read. The rules see the same claims they would see in the whole universe for every
			// entry they judge.
			const touched = [...new Set(scope.entityIds)];
			const judgedIds = [
				...new Set([
					...touched,
					...(await subjectsPointingAt(touched)),
					...(await groupsHeldBy(touched))
				])
			];
			if (judgedIds.length > LIST_LIMIT) {
				rows = await readable();
			} else {
				const around = await readable(
					ne(claim.sourceKind, 'derived'),
					or(inArray(claim.subjectEntityId, judgedIds), inArray(claim.objectEntityId, judgedIds))
				);
				const judgedSet = new Set(judgedIds);
				const functionalIds = new Set(predicates.filter((p) => p.functional).map((p) => p.id));
				const values = new Map<string, Set<string>>();
				for (const row of around) {
					if (row.objectId === null || !judgedSet.has(row.subjectId)) continue;
					if (!functionalIds.has(row.predicateId)) continue;
					const key = `${row.subjectId}|${row.predicateId}`;
					(values.get(key) ?? values.set(key, new Set()).get(key)!).add(row.objectId);
				}
				const compared = [
					...new Set([...values.values()].filter((set) => set.size > 1).flatMap((set) => [...set]))
				];
				const nesting =
					compared.length === 0
						? []
						: compared.length > LIST_LIMIT
							? await readable(containment)
							: await inBatches(compared, (batch) =>
									readable(containment, inArray(claim.subjectEntityId, batch))
								);
				// What the other holders of a judged group are said to be: a dead one holds nothing.
				const holders = [
					...new Set(
						around.flatMap((row) =>
							holderIds.includes(row.predicateId) &&
							row.objectId !== null &&
							judgedSet.has(row.objectId) &&
							!judgedSet.has(row.subjectId)
								? [row.subjectId]
								: []
						)
					)
				];
				const statuses =
					holders.length === 0 || statusIds.length === 0
						? []
						: await inBatches(holders, (batch) =>
								readable(
									inArray(claim.predicateId, statusIds),
									inArray(claim.subjectEntityId, batch)
								)
							);
				const seen = new Set(around.map((row) => row.id));
				rows = [...around, ...nesting.filter((row) => !seen.has(row.id)), ...statuses];
			}
		}

		const kindByEntity = new Map<string, string>();
		const claims: ConstraintClaim[] = rows.map((row) => {
			kindByEntity.set(row.subjectId, row.subjectKind);
			if (row.objectId !== null && row.objectKind !== null)
				kindByEntity.set(row.objectId, row.objectKind);
			return {
				id: row.id,
				predicateId: row.predicateId,
				subjectId: row.subjectId,
				objectId: row.objectId,
				literal: row.literal,
				validFrom: row.validFrom,
				validTo: row.validTo,
				derived: row.sourceKind === 'derived'
			};
		});
		const sourceById = new Map(rows.map((row) => [row.id, row.sourceKind]));

		const kindRows = await entityKindsForUniverse(tx, universeId);
		const keyById = new Map(kindRows.map((row) => [row.id, row.key]));
		const kinds = buildEntityKindIndex(
			kindRows.map((row) => ({
				key: row.key,
				parentKey: row.parentId ? (keyById.get(row.parentId) ?? null) : null
			}))
		);

		const { flags, judged } = findConstraintFlags({
			predicates,
			claims,
			kindOf: (entityId) => kindByEntity.get(entityId),
			kinds,
			...(scope ? { touched: scope.entityIds } : {})
		});

		// What is stored of the entries judged: a pending or a dismissed flag whose question is
		// about one of them.
		const judgedIds = judged ? [...judged] : null;
		const storedRows = await tx
			.select({
				id: proposal.id,
				key: proposal.flagKey,
				outcome: proposal.outcome,
				targetEntityId: proposal.targetEntityId,
				evidence: proposal.evidence
			})
			.from(proposal)
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.trigger, 'rules'),
					isNotNull(proposal.flagKey),
					inArray(proposal.outcome, ['pending', 'rejected']),
					judgedIds !== null && judgedIds.length <= LIST_LIMIT
						? inArray(proposal.targetEntityId, judgedIds)
						: undefined
				)
			);
		const stored = storedRows.filter(
			(row) => judged === null || (row.targetEntityId !== null && judged.has(row.targetEntityId))
		);
		const storedByKey = new Map(stored.map((row) => [row.key!, row]));
		const raisedKeys = new Set(flags.map((flag) => flag.key));

		const resolve = stored.filter((row) => row.outcome === 'pending' && !raisedKeys.has(row.key!));
		for (let at = 0; at < resolve.length; at += LIST_LIMIT) {
			await tx
				.update(proposal)
				.set({ outcome: 'superseded', decidedAt: new Date() })
				.where(
					inArray(
						proposal.id,
						resolve.slice(at, at + LIST_LIMIT).map((row) => row.id)
					)
				);
		}

		// Who each dismissed question about a group's holders named (LOR-2172): a question that names
		// nobody else has been answered, though one of them has since gone.
		const dismissedHolders = stored.flatMap((row) => {
			const evidence = row.evidence as RuleFlagEvidence;
			return row.outcome === 'rejected' && evidence.rule === 'two_holders'
				? [{ group: row.targetEntityId, people: new Set(evidence.claims.map((c) => c.subject.id)) }]
				: [];
		});
		const subjectOf = new Map(claims.map((c) => [c.id, c.subjectId]));
		const answered = (flag: RawFlag): boolean =>
			flag.rule === 'two_holders' &&
			dismissedHolders.some(
				(one) =>
					one.group === flag.focusId &&
					flag.claimIds.every((id) => one.people.has(subjectOf.get(id)!))
			);
		// Only the flags that need writing are quoted: a new one, or a pending one to compare.
		const toQuote = flags.filter(
			(flag) => storedByKey.get(flag.key)?.outcome !== 'rejected' && !answered(flag)
		);
		let raised = 0;
		let updated = 0;
		if (toQuote.length > 0) {
			const evidenceOf = await quoteFlags(tx, toQuote, {
				claimRows: new Map(rows.map((row) => [row.id, row])),
				predicateById,
				kindByEntity,
				sourceById
			});
			for (const flag of toQuote) {
				const evidence = evidenceOf.get(flag.key)!;
				const existing = storedByKey.get(flag.key);
				const rationale = renderFlagReason(evidence, 'en');
				if (existing) {
					if (stable(existing.evidence) !== stable(evidence)) {
						await tx
							.update(proposal)
							.set({ evidence, rationale })
							.where(eq(proposal.id, existing.id));
						updated += 1;
					}
					continue;
				}
				const inserted = await tx
					.insert(proposal)
					.values({
						universeId,
						trigger: 'rules',
						kind: 'flag',
						targetEntityId: flag.focusId,
						relatedEntityId: relatedEntityOf(flag, claims),
						patch: {},
						rationale,
						locale: 'en',
						evidence,
						credits: 0,
						// A rule wrote it: no model did, and nobody typed it. `human` says only the first.
						authorKind: 'human',
						origin: 'rules',
						flagKey: flag.key
					})
					.onConflictDoNothing()
					.returning({ id: proposal.id });
				raised += inserted.length;
			}
		}

		return { raised, resolved: resolve.length, updated, raising: flags.length };
	});
}

/** The other entry a flag is about, so that its page shows the flag too: the place a second claim
 * names, the other end of a claim that begins after an end, the object of a claim that does not
 * fit. The entry itself when there is no other. */
function relatedEntityOf(flag: RawFlag, claims: readonly ConstraintClaim[]): string {
	const last = claims.find((c) => c.id === flag.claimIds[flag.claimIds.length - 1]);
	if (!last) return flag.focusId;
	// The group is the focus; the second person is the other entry.
	if (flag.rule === 'two_holders') return last.subjectId;
	if (flag.rule === 'acts_after_end') {
		return last.subjectId === flag.focusId ? (last.objectId ?? flag.focusId) : last.subjectId;
	}
	return last.objectId !== null && last.objectId !== flag.focusId ? last.objectId : flag.focusId;
}

interface QuoteContext {
	claimRows: Map<
		string,
		{
			id: string;
			predicateId: string;
			subjectId: string;
			objectId: string | null;
			literal: { value: string | number | boolean; lang?: string } | null;
			sourceKind: string;
			validFrom: number | null;
			validTo: number | null;
		}
	>;
	predicateById: Map<
		string,
		{
			id: string;
			key: string;
			label: string;
			valueType: string | null;
			allowedFrom: string[];
			allowedTo: string[];
		}
	>;
	kindByEntity: Map<string, string>;
	sourceById: Map<string, string>;
}

/** The evidence of each flag: its claims with names, labels, sessions and the sentence they were
 * read from when they have one (guardrail 3). */
async function quoteFlags(
	tx: Pick<Db, 'select'>,
	flags: readonly RawFlag[],
	context: QuoteContext
): Promise<Map<string, RuleFlagEvidence>> {
	const claimIds = [...new Set(flags.flatMap((flag) => flag.claimIds))];
	const entityIds = new Set<string>();
	for (const flag of flags) entityIds.add(flag.focusId);
	for (const id of claimIds) {
		const row = context.claimRows.get(id)!;
		entityIds.add(row.subjectId);
		if (row.objectId !== null) entityIds.add(row.objectId);
	}

	const detail = new Map<
		string,
		{
			validLabel: string | null;
			revisionId: string | null;
			spanStart: number | null;
			spanEnd: number | null;
		}
	>();
	for (let at = 0; at < claimIds.length; at += LIST_LIMIT) {
		const rows = await tx
			.select({
				id: claim.id,
				validLabel: claim.validLabel,
				revisionId: claim.sourceRevisionId,
				spanStart: claim.spanStart,
				spanEnd: claim.spanEnd
			})
			.from(claim)
			.where(inArray(claim.id, claimIds.slice(at, at + LIST_LIMIT)));
		for (const row of rows) detail.set(row.id, row);
	}
	const revisionIds = [
		...new Set(
			[...detail.values()].map((d) => d.revisionId).filter((id): id is string => id !== null)
		)
	];
	const revisions = new Map<string, { entityId: string; body: string }>();
	for (let at = 0; at < revisionIds.length; at += LIST_LIMIT) {
		const rows = await tx
			.select({ id: revision.id, entityId: revision.entityId, body: revision.body })
			.from(revision)
			.where(inArray(revision.id, revisionIds.slice(at, at + LIST_LIMIT)));
		for (const row of rows) {
			revisions.set(row.id, row);
			entityIds.add(row.entityId);
		}
	}
	const names = new Map<string, string>();
	const texts = new Map<string, string>();
	const ids = [...entityIds];
	for (let at = 0; at < ids.length; at += LIST_LIMIT) {
		const rows = await tx
			.select({ id: entity.id, name: entity.name, body: entity.body })
			.from(entity)
			.where(inArray(entity.id, ids.slice(at, at + LIST_LIMIT)));
		for (const row of rows) {
			names.set(row.id, row.name);
			texts.set(row.id, row.body);
		}
	}
	const ref = (id: string) => ({ id, name: names.get(id) ?? '' });

	const claimEvidence = (id: string): FlagClaimEvidence => {
		const row = context.claimRows.get(id)!;
		const predicate = context.predicateById.get(row.predicateId)!;
		const extra = detail.get(id);
		const revisionRow = extra?.revisionId ? revisions.get(extra.revisionId) : undefined;
		// LOR-2277: a sentence the entry no longer holds is not quoted: the claim shows its line.
		const quote =
			extra &&
			revisionRow &&
			extra.spanStart !== null &&
			extra.spanEnd !== null &&
			texts
				.get(revisionRow.entityId)
				?.includes(revisionRow.body.slice(extra.spanStart, extra.spanEnd))
				? {
						entityId: revisionRow.entityId,
						entityName: names.get(revisionRow.entityId) ?? '',
						text: revisionRow.body.slice(extra.spanStart, extra.spanEnd),
						spanStart: extra.spanStart,
						spanEnd: extra.spanEnd
					}
				: null;
		return {
			claimId: id,
			sourceKind: row.sourceKind as FlagClaimSource,
			subject: ref(row.subjectId),
			predicate: { id: predicate.id, key: predicate.key, label: predicate.label },
			object:
				row.objectId !== null
					? { entity: ref(row.objectId) }
					: {
							value: row.literal!.value,
							...(row.literal!.lang !== undefined ? { lang: row.literal!.lang } : {})
						},
			validFrom: row.validFrom,
			validTo: row.validTo,
			validLabel: extra?.validLabel ?? null,
			quote
		};
	};

	const out = new Map<string, RuleFlagEvidence>();
	for (const flag of flags) {
		let constraint: RuleFlagEvidence['constraint'] = null;
		if (flag.rule === 'domain_range') {
			const row = context.claimRows.get(flag.claimIds[0]!)!;
			const predicate = context.predicateById.get(row.predicateId)!;
			constraint = {
				allowedFrom: predicate.allowedFrom,
				allowedTo: predicate.allowedTo,
				subjectKind: context.kindByEntity.get(row.subjectId) ?? null,
				objectKind: row.objectId !== null ? (context.kindByEntity.get(row.objectId) ?? null) : null,
				valueType: predicate.valueType
			};
		}
		out.set(flag.key, {
			version: 1,
			rule: flag.rule,
			key: flag.key,
			subject: ref(flag.focusId),
			claims: flag.claimIds.map(claimEvidence),
			overlap: flag.overlap,
			ending: flag.ending,
			violations: flag.violations,
			constraint
		});
	}
	return out;
}

/** LOR-1307: what a pending or a dismissed rule flag already asks about against one of `wrote`,
 * claims just read: the flag's other claims and their ends and, for two or more holders of a group
 * (LOR-2172), the people, by whichever claim they are said. `focusIds` are the entries those claims
 * are about, which is what a flag is filed under. */
export async function entriesRuledAgainst(
	db: Pick<Db, 'select'>,
	universeId: string,
	wrote: readonly { id: string; subjectId: string; objectId: string | null }[],
	focusIds: readonly string[]
): Promise<{
	entryIds: Set<string>;
	claimIds: Set<string>;
	holders: Map<string, Set<string>>;
}> {
	const ruled = {
		entryIds: new Set<string>(),
		claimIds: new Set<string>(),
		holders: new Map<string, Set<string>>()
	};
	if (wrote.length === 0 || focusIds.length === 0) return ruled;
	const claimIds = new Set(wrote.map((row) => row.id));
	const flags = await db
		.select({ evidence: proposal.evidence })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.trigger, 'rules'),
				isNotNull(proposal.flagKey),
				inArray(proposal.outcome, ['pending', 'rejected']),
				inArray(proposal.targetEntityId, [...focusIds])
			)
		);
	for (const { evidence } of flags) {
		const { claims, rule, subject } = evidence as RuleFlagEvidence;
		const people = new Set(rule === 'two_holders' ? claims.map((row) => row.subject.id) : []);
		const asked = wrote.some((row) => row.objectId === subject.id && people.has(row.subjectId));
		if (asked) {
			const known = ruled.holders.get(subject.id) ?? new Set<string>();
			ruled.holders.set(subject.id, new Set([...known, ...people]));
		}
		if (!asked && !claims.some((row) => claimIds.has(row.claimId))) continue;
		for (const row of claims) {
			if (claimIds.has(row.claimId)) continue;
			ruled.claimIds.add(row.claimId);
			ruled.entryIds.add(row.subject.id);
			if ('entity' in row.object) ruled.entryIds.add(row.object.entity.id);
		}
	}
	return ruled;
}
