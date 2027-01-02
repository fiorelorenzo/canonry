/**
 * LOR-2283: the copy of the world the desk keeps on the GM's device, so it finds at once and goes
 * on without a network. Only the world's GMs can ask for it. What the screen shows of it is the
 * desk's to decide; a covered screen shows what the players have.
 */
import {
	asc,
	alias,
	and,
	claimHoldsAtSql,
	desc,
	entityKindRootKey,
	entityRevealedExists,
	entriesRevealedInPart,
	eq,
	inArray,
	isNotNull,
	latestArtifacts,
	listRulesPages,
	offScreenClaimIds,
	sql,
	type Db
} from '@canonry/db';
import {
	claim,
	entity,
	entityKind,
	relationType,
	relationTypeLabel,
	revealedEntry
} from '@canonry/db/schema';
import { stripSecretsForPlayers } from '@canonry/lang';
import { relationWord } from '#lib/components/relations/types.ts';
import type { DeskTie, DeskWorld } from '#lib/desk/world.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import { isAmbientPackPayload } from '#lib/server/ambient-pack.ts';

export async function deskWorld(
	conn: Db,
	universeId: string,
	{
		atSession,
		locale,
		only
	}: {
		atSession: number | null;
		locale: Locale;
		/** Only these entries and the ties among them: what the page draws with at once. */
		only?: string[];
	}
): Promise<DeskWorld> {
	const subject = alias(entity, 'subject');
	const object = alias(entity, 'object');
	const [entries, copies, claims, secret, rules] = await Promise.all([
		conn
			.select({
				id: entity.id,
				slug: entity.slug,
				name: entity.name,
				aliases: entity.aliases,
				kind: entityKindRootKey(entity.kindId),
				type: entityKind.key,
				visibility: entity.visibility,
				body: entity.body,
				coverId: entity.coverAssetId,
				ordinal: entity.sessionOrdinal,
				revealed: sql<boolean>`${entityRevealedExists(sql`"entity"."id"`)}`
			})
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(and(eq(entity.universeId, universeId), only ? inArray(entity.id, only) : undefined))
			// The latest written first, which is the order the first desk offers them in.
			.orderBy(desc(entity.updatedAt), asc(entity.name), asc(entity.id)),
		conn
			.select({ id: revealedEntry.entityId, name: revealedEntry.name, body: revealedEntry.body })
			.from(revealedEntry)
			.where(eq(revealedEntry.universeId, universeId)),
		conn
			.select({
				id: claim.id,
				from: claim.subjectEntityId,
				to: claim.objectEntityId,
				key: relationType.key,
				label: sql<string>`coalesce(${relationTypeLabel.label}, ${relationType.label})`,
				inverse: sql<string>`coalesce(${relationTypeLabel.inverseLabel}, ${relationType.inverseLabel})`,
				source: claim.sourceKind
			})
			.from(claim)
			.innerJoin(relationType, eq(relationType.id, claim.predicateId))
			.leftJoin(
				relationTypeLabel,
				and(
					eq(relationTypeLabel.relationTypeId, relationType.id),
					eq(relationTypeLabel.locale, locale)
				)
			)
			.innerJoin(subject, eq(subject.id, claim.subjectEntityId))
			.innerJoin(object, eq(object.id, claim.objectEntityId))
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.status, 'active'),
					isNotNull(claim.objectEntityId),
					only ? inArray(claim.subjectEntityId, only) : undefined,
					only ? inArray(claim.objectEntityId, only) : undefined,
					claimHoldsAtSql(atSession)
				)
			),
		offScreenClaimIds(conn, universeId),
		listRulesPages(conn, universeId)
	]);

	const byId = new Map(copies.map((copy) => [copy.id, copy]));
	const part = await entriesRevealedInPart(
		conn,
		entries.map((one) => one.id)
	);
	const places = entries.filter((one) => one.kind === 'place');
	const packs = await latestArtifacts(conn, {
		universeId,
		kind: 'ambient_pack',
		subjectEntityIds: places.map((one) => one.id)
	});

	// A shipped statement is worded from the catalogue in the reader's language (decision L1).
	const words = messages(locale).relationTypeLabel;
	// One tie once, as somebody wrote it rather than as it was read or a rule derived it.
	const rank = (source: string) => (source === 'derived' ? 2 : source === 'reading' ? 1 : 0);
	claims.sort((a, b) => rank(a.source) - rank(b.source));
	const ties = new Map<string, DeskTie>();
	/** Who holds what, however it was worded: to keep a thing and to own it read alike. */
	const held = new Set<string>();
	for (const one of claims) {
		const to = one.to!;
		const label = relationWord(words, { key: one.key, direction: 'from', label: one.label });
		const inverse = relationWord(words, { key: one.key, direction: 'to', label: one.inverse });
		const key = `${one.from}\n${to}\n${label}`;
		if (ties.has(key) || ties.has(`${to}\n${one.from}\n${inverse}`)) continue;
		if (one.key === 'owns' || one.key === 'keeps') {
			const hold = `${one.from}\n${to}`;
			if (rank(one.source) > 0 && held.has(hold)) continue;
			held.add(hold);
		}
		ties.set(key, {
			from: one.from,
			to,
			label,
			inverse,
			secret: secret.has(one.id),
			mark: one.source === 'reading' ? 'read' : one.source === 'derived' ? 'derived' : null
		});
	}

	return {
		entries: entries.map((one) => {
			const onlyYou = one.visibility === 'gm_only';
			const copy = !onlyYou && one.revealed ? byId.get(one.id) : undefined;
			const known = !onlyYou && one.revealed;
			return {
				id: one.id,
				slug: one.slug,
				name: one.name,
				aliases: one.aliases.map((other) => other.text),
				kind: one.kind,
				type: one.type,
				onlyYou,
				body: one.body,
				coverId: one.coverId,
				players: known ? (part.has(one.id) ? 'part' : 'whole') : 'none',
				playersName: known ? (copy?.name ?? one.name) : null,
				// As a player reads it: a link is its words.
				playersText: known ? stripMentionSyntax(stripSecretsForPlayers(copy?.body ?? '')) : null,
				ordinal: one.ordinal
			};
		}),
		ties: [...ties.values()],
		rules: rules.map((page) => ({ id: page.id, title: page.title, body: page.body })),
		sounds: places.flatMap((place) => {
			const artifact = packs.get(place.id);
			return artifact && isAmbientPackPayload(artifact.payload) && artifact.payload.layers.length
				? [{ placeId: place.id, packId: artifact.id, layers: artifact.payload.layers.length }]
				: [];
		})
	};
}
