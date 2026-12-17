import {
	and,
	entityKindIndexForUniverse,
	eq,
	existingSessionOrdinals,
	sessionsForUniverse,
	sql
} from '@canonry/db';
import {
	claim,
	validateClaim,
	validateClaimInterval,
	type ClaimLiteral,
	type ClaimViolation
} from '@canonry/db/schema';
import { z } from 'zod';
import { audienceOf, type ToolContext } from '../context.js';
import { evidenceInput, resolveEvidence } from '../evidence.js';
import { entryRef, findEntry, mayRead, type ReadableEntry } from '../queries/entries.js';
import {
	ProposalFiledSchema,
	alreadyFiled,
	fileProposal,
	pendingClaimLike
} from '../queries/file-proposal.js';
import { findPredicate, requireKnownPredicates, validKindKeys } from '../queries/vocabulary.js';
import { ClaimObjectSchema, EntryRefSchema, entryReference } from '../schemas.js';
import { defineTool, ToolError } from '../tool.js';

const ObjectInput = z.discriminatedUnion('kind', [
	z.object({
		kind: z.literal('entry'),
		entry: entryReference.describe('The entry the subject is connected to.')
	}),
	z.object({
		kind: z.literal('literal'),
		value: z
			.union([z.string().max(2000), z.number(), z.boolean()])
			.describe('The value, of the type the predicate takes (text, number or boolean).'),
		lang: z
			.string()
			.trim()
			.min(2)
			.max(20)
			.optional()
			.describe('The language a text value is written in, as a BCP-47 tag, when it matters.')
	})
]);

/** The kinds a message may name to this caller: all of them for the GM, otherwise only those the
 * table can see, so a predicate's domain cannot be used to read the name of a kind it cannot. */
async function nameable(ctx: ToolContext, kinds: readonly string[]): Promise<string> {
	if (audienceOf(ctx.caller) === 'gm') return kinds.join(', ');
	const visible = new Set(await validKindKeys(ctx));
	const shown = kinds.filter((kind) => visible.has(kind));
	return shown.length > 0 ? shown.join(', ') : 'a kind you cannot see';
}

async function explain(
	ctx: ToolContext,
	violation: ClaimViolation,
	predicate: { key: string; valueType: string | null; allowedFrom: string[]; allowedTo: string[] },
	subject: ReadableEntry,
	object: ReadableEntry | null
): Promise<string> {
	switch (violation) {
		case 'objectKindMismatch':
			return `"${predicate.key}" is not a predicate that takes this kind of object.`;
		case 'selfClaim':
			return 'A claim cannot connect an entry to itself.';
		case 'subjectNotInDomain':
			return `"${predicate.key}" starts from ${await nameable(ctx, predicate.allowedFrom)}, and "${subject.name}" is a ${subject.kind}.`;
		case 'objectNotInRange':
			return `"${predicate.key}" points at ${await nameable(ctx, predicate.allowedTo)}, and "${object?.name ?? 'the object'}" is a ${object?.kind ?? 'different kind'}.`;
		case 'valueTypeMismatch':
			return `"${predicate.key}" takes a ${predicate.valueType ?? 'different'} value.`;
	}
}

async function readableEntry(
	ctx: ToolContext,
	reference: string,
	role: 'subject' | 'object'
): Promise<ReadableEntry> {
	const found = await findEntry(ctx, reference);
	if (!found) throw new ToolError('not_found', `No entry "${reference}" in this world.`);
	if (!mayRead(ctx, found)) {
		throw new ToolError(
			'forbidden',
			`"${found.name}" has not been revealed to the table, so a claim cannot be proposed about it as the ${role}.`
		);
	}
	return found;
}

export const proposeClaim = defineTool({
	name: 'propose_claim',
	title: 'Propose a claim',
	description:
		'Propose one claim for the world graph: a subject entry, a predicate and an object that is ' +
		'another entry or a value (for example Aldric Vane, member_of, the Harbour Watch; or Aldric Vane, ' +
		'statement, "dismissed after the Sable Winter"). It only files a proposal for the GM to read and ' +
		'accept or reject in Canonry: no claim is written and you cannot accept it. The predicate must be ' +
		'one the world has, and the claim must fit it: the subject’s kind in the predicate’s domain, ' +
		'the object’s kind in its range, a value of the type it takes; a claim that does not fit is ' +
		'refused with the reason. Evidence is required: at least one quote, each a sentence of an existing ' +
		'entry or a passage of a source you were given, copied exactly; a call without it, or with a quote ' +
		'that is not in the text, is refused. The GM’s assistant may also say from which session to which ' +
		'the claim holds (validFrom and validTo, session numbers as in world_at_session, either may be ' +
		'left out for open). It returns the proposal id, never a claim that anything changed or that the ' +
		'world is consistent.',
	inputSchema: z.object({
		subject: entryReference.describe('The entry the claim is about.'),
		predicate: z
			.string()
			.trim()
			.min(1)
			.max(100)
			.describe(
				'The predicate’s key, as entity_claims returns it (located_in, member_of, statement).'
			),
		object: ObjectInput,
		validFrom: z
			.number()
			.int()
			.min(1)
			.optional()
			.describe('The first session number the claim holds at. Left out: it always has.'),
		validTo: z
			.number()
			.int()
			.min(1)
			.optional()
			.describe('The last session number the claim holds at. Left out: it still does.'),
		validLabel: z
			.string()
			.trim()
			.min(1)
			.max(200)
			.optional()
			.describe('The in-world date as the story writes it, for display only.'),
		summary: z
			.string()
			.trim()
			.min(1)
			.max(500)
			.describe('One or two sentences for the GM: what the claim is and why.'),
		evidence: evidenceInput
	}),
	outputSchema: ProposalFiledSchema.extend({
		claim: z.object({
			subject: EntryRefSchema,
			predicate: z.string(),
			object: ClaimObjectSchema
		})
	}),
	annotations: {
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: false,
		openWorldHint: false
	},
	scope: 'canon:propose',
	async run(ctx, input) {
		const gm = audienceOf(ctx.caller) === 'gm';
		const subject = await readableEntry(ctx, input.subject, 'subject');
		await requireKnownPredicates(ctx, [input.predicate]);
		const predicate = await findPredicate(ctx, input.predicate);
		if (!predicate) {
			throw new ToolError('invalid_input', `Unknown predicate "${input.predicate}".`);
		}

		const wantsEntry = predicate.objectKind === 'entity';
		if (wantsEntry !== (input.object.kind === 'entry')) {
			throw new ToolError(
				'invalid_input',
				wantsEntry
					? `"${predicate.key}" connects two entries: give object as { kind: "entry", entry }.`
					: `"${predicate.key}" takes a value: give object as { kind: "literal", value }.`
			);
		}
		const object =
			input.object.kind === 'entry' ? await readableEntry(ctx, input.object.entry, 'object') : null;
		const literal: ClaimLiteral | null =
			input.object.kind === 'literal'
				? input.object.lang !== undefined
					? { value: input.object.value, lang: input.object.lang }
					: { value: input.object.value }
				: null;

		const violations = validateClaim(
			{
				subjectKind: subject.kind,
				objectEntityKind: object?.kind ?? null,
				objectLiteral: literal,
				selfLoop: object !== null && object.id === subject.id
			},
			predicate,
			await entityKindIndexForUniverse(ctx.db, ctx.universe.id)
		);
		if (violations.length > 0) {
			const reasons = await Promise.all(
				violations.map((violation) => explain(ctx, violation, predicate, subject, object))
			);
			throw new ToolError(
				'invalid_input',
				`That claim does not fit the predicate: ${reasons.join(' ')}`
			);
		}

		const timing = {
			validFrom: input.validFrom ?? null,
			validTo: input.validTo ?? null,
			validLabel: input.validLabel ?? null
		};
		const dated =
			timing.validFrom !== null || timing.validTo !== null || timing.validLabel !== null;
		if (dated && !gm) {
			// A session ordinal says a session exists, which a table caller may not be told.
			throw new ToolError(
				'forbidden',
				'Only the GM’s assistant can say from which session a claim holds. Leave validFrom, validTo and validLabel out.'
			);
		}
		if (dated) await requireInterval(ctx, timing);

		if (gm) await requireNew(ctx, predicate.id, subject.id, object, literal, timing);

		const evidence = await resolveEvidence(ctx, input.evidence);
		const patch = {
			...(literal ?? {}),
			...(timing.validFrom !== null ? { validFrom: timing.validFrom } : {}),
			...(timing.validTo !== null ? { validTo: timing.validTo } : {}),
			...(timing.validLabel !== null ? { validLabel: timing.validLabel } : {})
		};
		const kind = object ? ('relation' as const) : ('value_claim' as const);
		const waiting = await pendingClaimLike(ctx, {
			kind,
			targetEntityId: subject.id,
			relationTypeId: predicate.id,
			...(object ? { relatedEntityId: object.id } : {}),
			patch
		});
		const filed = waiting
			? alreadyFiled(ctx, waiting, kind)
			: await fileProposal(ctx, {
					kind,
					targetEntityId: subject.id,
					relationTypeId: predicate.id,
					...(object ? { relatedEntityId: object.id } : {}),
					rationale: input.summary,
					evidence,
					patch
				});
		return {
			...filed,
			claim: {
				subject: entryRef(subject),
				predicate: predicate.key,
				object: object
					? { kind: 'entry' as const, entry: entryRef(object) }
					: {
							kind: 'literal' as const,
							value: literal!.value,
							lang: literal!.lang ?? null
						}
			}
		};
	}
});

async function requireInterval(
	ctx: ToolContext,
	timing: { validFrom: number | null; validTo: number | null; validLabel: string | null }
): Promise<void> {
	if (validateClaimInterval(timing).includes('endsBeforeItStarts')) {
		throw new ToolError(
			'invalid_input',
			`validFrom (${timing.validFrom}) is after validTo (${timing.validTo}): a claim holds from one session to a later one.`
		);
	}
	const ends = [timing.validFrom, timing.validTo].filter((end): end is number => end !== null);
	const have = await existingSessionOrdinals(ctx.db, ctx.universe.id, ends);
	const missing = [...new Set(ends.filter((end) => !have.has(end)))];
	if (missing.length > 0) {
		const sessions = await sessionsForUniverse(ctx.db, ctx.universe.id);
		throw new ToolError(
			'invalid_input',
			`No session has the number ${missing.join(', ')}. ` +
				(sessions.length > 0
					? `The sessions are numbered ${sessions.map((s) => s.ordinal).join(', ')}.`
					: 'This world has no sessions yet, so leave validFrom and validTo out.')
		);
	}
}

/** The GM's assistant is told when the world already says it: an active claim with the same
 * subject, predicate, object and interval, from any source. A table caller is not, because "it
 * already says so" about a claim it cannot read would be a probe. */
async function requireNew(
	ctx: ToolContext,
	predicateId: string,
	subjectId: string,
	object: ReadableEntry | null,
	literal: ClaimLiteral | null,
	timing: { validFrom: number | null; validTo: number | null }
): Promise<void> {
	const [existing] = await ctx.db
		.select({ id: claim.id })
		.from(claim)
		.where(
			and(
				eq(claim.universeId, ctx.universe.id),
				eq(claim.status, 'active'),
				eq(claim.predicateId, predicateId),
				eq(claim.subjectEntityId, subjectId),
				object
					? eq(claim.objectEntityId, object.id)
					: sql`${claim.objectLiteral} @> ${JSON.stringify({ value: literal?.value })}::jsonb`,
				sql`${claim.validFrom} is not distinct from ${timing.validFrom}::integer`,
				sql`${claim.validTo} is not distinct from ${timing.validTo}::integer`
			)
		)
		.limit(1);
	if (existing) {
		throw new ToolError(
			'invalid_input',
			`The world already says this (claim ${existing.id}). Use entity_claims to read what it says about the subject.`
		);
	}
}
