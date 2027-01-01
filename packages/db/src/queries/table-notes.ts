// LOR-2272, guardrail 6: a note taken at the table is the GM's own observation and is stored in a
// secret block. The ones written before that sit in the open under a bold "Table note" label: this
// hides them where players were not given them, and names the entries where they were.
import { asSecretBlock, splitSecretBlocks, stripSecretsForPlayers } from '@canonry/lang';
import { and, asc, eq, inArray, like, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { revealedClaim, revealedEntry } from '../schema/players.js';
import { proposal } from '../schema/proposal.js';
import { revision } from '../schema/revision.js';
import { readableKeys, withdrawHiddenText } from './revealed.js';
import { entityRevealedExists, publiclyVisible } from './visibility.js';

/** How a note at the table was written into an entry before LOR-2272. */
const OLD_LABEL = '\\*\\*Table note, [^\\n]*?:\\*\\* ';

/** Where `body` holds an old note in the open: the whole note when it is one of `notes` word for
 * word, and its first paragraph when it was edited since. */
function openNotes(body: string, notes: readonly string[]): { start: number; end: number }[] {
	return splitSecretBlocks(body).flatMap((segment) => {
		if (segment.kind !== 'body') return [];
		const found: { start: number; end: number }[] = [];
		for (const match of segment.text.matchAll(new RegExp(`^${OLD_LABEL}`, 'gm'))) {
			const start = segment.start + match.index;
			if (found.some((other) => start < other.end)) continue;
			const said = start + match[0].length;
			const note = notes.find((text) => body.startsWith(text, said));
			const rest = body.slice(said + (note?.length ?? 0), segment.end);
			const stop = rest.search(note ? /\r?\n/ : /\r?\n[ \t]*\r?\n/);
			found.push({ start, end: stop < 0 ? segment.end : segment.end - rest.length + stop });
		}
		return found;
	});
}

/** `body` with each of `spans` in a secret block of its own. */
function fenced(body: string, spans: readonly { start: number; end: number }[]): string {
	return [...spans]
		.reverse()
		.reduce(
			(text, { start, end }) =>
				text.slice(0, start) + asSecretBlock(text.slice(start, end)) + text.slice(end),
			body
		);
}

/** Hides the old table notes players were not given, in entries and in notes still to decide.
 * Each note is looked at once: one the GM later takes out of its block stays out. */
export async function hideOldTableNotes(db: Db): Promise<number> {
	return db.transaction(async (tx) => {
		const filed = await tx
			.select()
			.from(proposal)
			.where(
				and(
					eq(proposal.trigger, 'table'),
					sql`${proposal.evidence} ->> 'source' = 'table-quick-note'`,
					sql`not ${proposal.evidence} ? 'noteChecked'`
				)
			)
			.for('update', { skipLocked: true });
		if (filed.length === 0) return 0;
		let hidden = 0;
		const written = new Map<string, string[]>();
		for (const row of filed) {
			const note = String((row.evidence as { note?: unknown }).note ?? '');
			const patch = row.patch as { after?: string };
			if (row.outcome === 'pending' && typeof patch.after === 'string') {
				const after = fenced(patch.after, openNotes(patch.after, [note]));
				if (after !== patch.after) {
					await tx
						.update(proposal)
						.set({ patch: { ...patch, after } })
						.where(eq(proposal.id, row.id));
					hidden++;
				}
			} else if (row.targetEntityId) {
				const notes = written.get(row.targetEntityId) ?? [];
				written.set(row.targetEntityId, [...notes, note]);
			}
		}
		for (const [entityId, notes] of written) {
			const [entry] = await tx
				.select()
				.from(entity)
				.where(eq(entity.id, entityId))
				.for('no key update');
			if (!entry) continue;
			const [copy] = await tx
				.select({ body: revealedEntry.body })
				.from(revealedEntry)
				.where(eq(revealedEntry.entityId, entityId));
			const told = await tx
				.select()
				.from(revealedClaim)
				.where(eq(revealedClaim.sourceEntityId, entityId));
			// A sentence of it players read, on the page or behind a link or fact they were told.
			const read = new Set([
				...(copy ? readableKeys(copy.body) : []),
				...told.flatMap((claim) =>
					claim.sourceBody === null
						? []
						: readableKeys(claim.sourceBody.slice(claim.spanStart!, claim.spanEnd!))
				)
			]);
			const spans = openNotes(entry.body, notes).filter(
				({ start, end }) => !readableKeys(entry.body.slice(start, end)).some((key) => read.has(key))
			);
			if (spans.length === 0) continue;
			const body = fenced(entry.body, spans);
			await tx.update(entity).set({ body, updatedAt: new Date() }).where(eq(entity.id, entityId));
			await tx.insert(revision).values({
				universeId: entry.universeId,
				entityId,
				authorKind: 'human',
				name: entry.name,
				body
			});
			await withdrawHiddenText(tx, entityId, body);
			hidden += spans.length;
		}
		await tx
			.update(proposal)
			.set({ evidence: sql`${proposal.evidence} || '{"noteChecked": true}'::jsonb` })
			.where(
				inArray(
					proposal.id,
					filed.map((row) => row.id)
				)
			);
		return hidden;
	});
}

/** The entries whose players read an old table note, for the GM to decide. */
export async function entriesWithOpenNotes(
	db: Pick<Db, 'select'>,
	universeId: string
): Promise<{ slug: string; name: string }[]> {
	const rows = await db
		.select({ slug: entity.slug, name: entity.name, body: revealedEntry.body })
		.from(revealedEntry)
		.innerJoin(entity, eq(entity.id, revealedEntry.entityId))
		.where(
			and(
				eq(revealedEntry.universeId, universeId),
				publiclyVisible(entity.visibility),
				entityRevealedExists(sql`"entity"."id"`),
				like(revealedEntry.body, '%**Table note, %')
			)
		)
		.orderBy(asc(entity.name));
	const open = new RegExp(`^${OLD_LABEL}`, 'm');
	return rows.flatMap(({ slug, name, body }) =>
		open.test(stripSecretsForPlayers(body)) ? [{ slug, name }] : []
	);
}
