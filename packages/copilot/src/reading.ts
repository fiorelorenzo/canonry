/**
 * The reading pass (LOR-1299, design "Readings, and why they need no accept"): the cheap model
 * reads the sentences of a saved entry that nothing has read yet and code turns what it says into
 * `reading` claims. The model only quotes and names; code locates every quote in the stored body,
 * resolves every name against the entries that exist, checks every claim against its predicate and
 * drops what it cannot hold to the text. A name nothing goes by becomes a `draft_entity` proposal
 * and never an entry. `applyReading` (`@canonry/db`) is the one writer and says what happens to the
 * claims of sentences that stayed, changed or went.
 *
 * With generation off no model is called (guardrail 4); the claims still follow their sentences,
 * so a removed sentence takes its claims with it and an edited one keeps them until it is read.
 */
import { resolveModel, withUsage } from '@canonry/ai';
import {
	applyReading,
	entityKindIndexForUniverse,
	eq,
	isNull,
	listEntityKindsForUniverse,
	or,
	entriesGoingBy,
	entriesNamedPartly,
	readableSentences,
	readingSubject,
	readingTarget,
	sentenceHash,
	withoutShadowed,
	type ApplyReadingOutcome,
	type Db,
	type ReadableName,
	type ReadingDraft,
	type ReadingResult,
	type ReadingSubject,
	type ReadingTarget
} from '@canonry/db';
import {
	entityKindAdmitted,
	relationType,
	validateClaim,
	type ClaimLiteral
} from '@canonry/db/schema';
import {
	detectLanguage,
	entriesNamed,
	bareNameKey,
	kindLedName,
	nameKey,
	sentenceSpans,
	stripMentionSyntax,
	type Locale,
	type SentenceSpan,
	stripSecretsForPlayers,
	wordsOfLongerNames,
	writtenRuns
} from '@canonry/lang';
import { generateObject } from 'ai';
import { z } from 'zod';
import { routeModel, type GatewayWrapper, type ModelFactory } from './models.js';
import { AiDisabledError, requireAiEnabled } from './propagate.js';
import {
	CONTAINMENT,
	isEmployer,
	isNoNewName,
	isStateValue,
	placeWritten,
	statedPredicate,
	withoutTitle
} from './reading-refusals.js';
import { placeInPlace } from './relation-types.js';
import { READING_DRAFT_RATIONALE } from './speech.js';

/** Sentences per model call: keeps the answer of a long entry inside one output. */
const SENTENCES_PER_CALL = 40;
/** The sentences sent as context around each one to read, and from the top of the entry: who a
 * pronoun means is said close by or at the start, and a long entry is not sent whole each time. */
const CONTEXT_AROUND = 2;
const CONTEXT_LEAD = 3;
/** Reads of an entry that moved under the model before giving up: the save that moved it has its
 * own job. */
const ATTEMPTS = 3;
/** The entry's own token for "this entry" in the model's answer. */
const SELF = '@self';
/**
 * When a sentence says that what it states is so (LOR-2254). The model says it of every claim and
 * code keeps `now` and `past`. A claim's interval is in table sessions and a sentence about the
 * world's past names none, so a claim read from the past holds from then on: what has `ended` would
 * be stated as holding still, and what is `not_yet` as holding already.
 */
const HOLDS = ['now', 'past', 'ended', 'not_yet'] as const;
const KEPT: ReadonlySet<string | undefined> = new Set(['now', 'past']);

export interface ReadEntryInput {
	db: Db;
	userId: string;
	universeId: string;
	entityId: string;
	/** The interface locale of the save, for a draft's rationale. */
	locale: Locale;
	modelFactory: ModelFactory;
	gateway: GatewayWrapper;
	requestId?: string;
}

export type ReadEntryResult =
	ApplyReadingOutcome | { status: 'no-change' } | { status: 'ai-disabled' };

/** A call of the reading prompt. */
type SentenceCall = ReadEntryInput & {
	/** The priced operation, `reading.extract` for a save. */
	operation?: string;
	signal?: AbortSignal;
};

type Predicate = typeof relationType.$inferSelect;

export async function readEntry(input: ReadEntryInput): Promise<ReadEntryResult> {
	const first = await readCurrent(input);
	if (first.status !== 'applied' || !first.reread) return first;
	// A correction lapsed (LOR-1301): the sentences it had kept out are read again now.
	const again = await readCurrent(input);
	if (again.status !== 'applied') return again;
	return {
		status: 'applied',
		added: first.added + again.added,
		retracted: first.retracted + again.retracted,
		corrected: first.corrected + again.corrected,
		drafts: first.drafts + again.drafts
	};
}

async function readCurrent(input: ReadEntryInput): Promise<ReadEntryResult> {
	// An entry that moved while the model read is read again as it is now: another job of the
	// same entry, say, which left this one's sentence unread.
	let outcome = await readOnce(input);
	for (let attempt = 1; attempt < ATTEMPTS && outcome.status === 'stale'; attempt++) {
		outcome = await readOnce(input);
	}
	return outcome;
}

async function readOnce(input: ReadEntryInput): Promise<ReadEntryResult> {
	const { db, locale } = input;
	const target = await readingTarget(db, input.entityId);
	if (!target) return { status: 'no-change' };

	try {
		await requireAiEnabled(db, input.universeId);
	} catch (err) {
		if (!(err instanceof AiDisabledError)) throw err;
		// Stale is read again, or the sentence it moved to would not be marked as waiting.
		const kept = await applyReading(db, { target, result: null, locale });
		return kept.status === 'stale' ? kept : { status: 'ai-disabled' };
	}

	const sentences = unreadSentences(
		target,
		await entriesGoingBy(
			db,
			target.universeId,
			(target.read?.unresolved ?? []).map((item) => item.name)
		)
	);
	const { result, failure } = await readSentences(input, target, sentences).catch(
		(error: unknown): Reading => ({ result: null, failure: { error } })
	);
	// What was read before a call failed is kept, so the next read does not pay for it again;
	// the rest stays unread, and the claims of the sentences that went go all the same.
	const outcome = await applyReading(db, { target, result, locale });
	if (failure) throw failure.error;
	return outcome;
}

/** The sentences nothing has read, plus the read ones that named something which one entry now
 * goes by (a draft the GM confirmed, for one). */
function unreadSentences(target: ReadingTarget, names: ReadableName[]): SentenceSpan[] {
	const read = new Map<string, number>();
	for (const hash of target.read?.sentences ?? []) read.set(hash, (read.get(hash) ?? 0) + 1);
	const nowNamed = new Set(
		(target.read?.unresolved ?? [])
			.filter((item) => entriesNamed(names, item.name).length === 1)
			.map((item) => item.sentence)
	);
	return target.own.filter((span) => {
		const hash = sentenceHash(span.text);
		const left = read.get(hash) ?? 0;
		if (left > 0) read.set(hash, left - 1);
		return left === 0 || nowNamed.has(hash);
	});
}

function readingSchema(predicateKeys: [string, ...string[]], kindKeys: [string, ...string[]]) {
	// Every property required: OpenAI's structured output refuses an optional one.
	return z.object({
		claims: z.array(
			z.object({
				sentence: z.number().int(),
				quote: z.string(),
				subject: z.string(),
				predicate: z.enum(predicateKeys),
				object: z.string(),
				// A missing or odd value answers nothing: code drops that claim, and the call
				// does not fail for it. `catch` to a value would put a `default` in the schema.
				holds: z
					.enum(HOLDS)
					.describe(
						'When the sentence says this claim is so. now: it is so. past: it happened or ' +
							'began before, and nothing says it stopped. ended: it was so and the sentence ' +
							'says it no longer is (used to, formerly, until or before something). not_yet: ' +
							'it is only to come: planned, wanted, intended, announced, about to happen, on ' +
							'a condition, or was going to happen. Somebody going, leaving or travelling to ' +
							'a place is not_yet there, also when they set off in the past, until the ' +
							'sentence says they arrived or moved there.'
					)
					.catch(undefined as unknown as (typeof HOLDS)[number])
			})
		),
		names: z.array(z.object({ name: z.string(), kind: z.enum(kindKeys) }))
	});
}

/** What `readingSchema` parses to. */
interface Answer {
	claims: {
		sentence: number;
		quote: string;
		subject: string;
		predicate: string;
		object: string;
		holds?: (typeof HOLDS)[number];
	}[];
	names: { name: string; kind: string }[];
}

const SYSTEM =
	'You read sentences of a tabletop RPG wiki entry, written by the game master in any ' +
	'language, and report what they state as structured claims. Report only what a sentence ' +
	'itself states as true of the world: nothing negated, asked, hypothetical, planned, rumoured ' +
	'or merely believed, nothing somebody in the world is only said to say, swear or claim, and ' +
	'nothing you know or infer from elsewhere. A link you are not sure of is worse than one you ' +
	'miss. In “the porter tells everyone that the bridge is ' +
	'down”, nothing is stated about the bridge. When in doubt, leave it out.\n' +
	'For each claim give the number of the sentence it is in, a quote copied exactly from that ' +
	`sentence, the predicate key, the subject and the object. Write ${SELF} for the entry itself, ` +
	'including a pronoun or an implied subject that refers to it, also where the pronoun is the ' +
	'object, and never write a pronoun itself as a subject or an object. A sentence in the ' +
	'entry of a place puts somebody there only when it says where they are or live, not when it ' +
	'only says what they do.\n' +
	'A direction, a distance or nearness (south of, near, two days from, on the border of, ' +
	'outside, facing) never puts one thing inside another: claim located_in or part_of only ' +
	'where the sentence says the one is in the other. Living, staying, having arrived or moved ' +
	'somewhere, and being kept somewhere, are located_in. Coming from, visiting or passing by a ' +
	'place states no link, and neither does doing business with somebody. Born somewhere is ' +
	'born_in and dying somewhere died_in, never located_in. Working at a place is works_at; ' +
	'working for a person or a group is employs with the employer as the subject, not ' +
	'membership.\n' +
	'A title that names the chief of a group ("captain of the watch", "capitana della guardia"), ' +
	'also alone on a line, says @self commands it. A sentence with no subject is about the ' +
	'entry, and each of its parts states its own claim: born in one place and living in another ' +
	'are two.\n' +
	'Write any other subject or ' +
	'object as the name is written in that sentence, not translated; if the sentence does not ' +
	'name it, leave the claim out. For a predicate that takes a value, the object is the words of ' +
	'the sentence, copied exactly and not translated.\n' +
	'A status is the condition something is in now: whether it lives, exists, still operates, is ' +
	'whole or is free, such as missing or in ruins. It never says what something is: a role, ' +
	'title, office, trade, kind of place or description is no status, and neither is a fragment ' +
	'that only names one. Nor is where something is. Give only the words of the condition, ' +
	'without the intensifiers, durations or comparisons around them. Who keeps, leads, serves ' +
	'or belongs to something is that relation, where a predicate fits, and not a status.\n' +
	'Ownership is said by a noun naming who something belongs to, by a verb of having or owning ' +
	'it, or by a possessive. The owner is always the subject and the thing the object, also ' +
	'where the sentence starts from the thing. Keeping, holding, guarding or looking after ' +
	'something is keeps and not owns, and running or managing a place for somebody is neither.\n' +
	'In names, list every proper name of a person, place, group, item or event that the ' +
	'sentences mention, as written, with its kind. A name is what one particular thing is ' +
	'called: a pronoun, a title or office on its own, and a common noun with an article that ' +
	'refers back to something are not names, capitalised or not. A name written with a title ' +
	'in front of it is written whole, title included. Common nouns are not names. Words that ' +
	`stand for the entry itself, such as a short or translated form of its name, are the entry: ` +
	`write ${SELF} for them and leave them out of names.`;

/** The entry around a batch: its opening sentences and the neighbours of each sentence to read,
 * in order, with a mark where some were left out. */
function contextFor(all: SentenceSpan[], batch: SentenceSpan[]): string {
	const reading = new Set(batch.map((span) => span.start));
	const kept = new Set<number>();
	for (let at = 0; at < all.length; at++) {
		if (at < CONTEXT_LEAD) kept.add(at);
		if (!reading.has(all[at]!.start)) continue;
		for (let near = at - CONTEXT_AROUND; near <= at + CONTEXT_AROUND; near++) {
			if (near >= 0 && near < all.length) kept.add(near);
		}
	}
	const lines: string[] = [];
	let last = -1;
	for (const at of [...kept].sort((a, b) => a - b)) {
		if (at > last + 1) lines.push('[\u2026]');
		lines.push(all[at]!.text);
		last = at;
	}
	return lines.join('\n');
}

interface Reading {
	/** Null when there was something to read and no call succeeded. */
	result: ReadingResult | null;
	/** The call that failed, after which no further one was made. */
	failure: { error: unknown } | null;
}

async function readSentences(
	input: SentenceCall,
	target: ReadingSubject,
	sentences: SentenceSpan[]
): Promise<Reading> {
	const { db } = input;
	if (sentences.length === 0) {
		return {
			result: { sentenceStarts: [], claims: [], drafts: [], unresolved: [], model: null },
			failure: null
		};
	}
	const predicates = withoutShadowed(
		await db
			.select()
			.from(relationType)
			.where(or(isNull(relationType.universeId), eq(relationType.universeId, target.universeId)))
	)
		// `statement` would be the sentence itself, and a yes or no is never words of it.
		// `lives_in` is for a link written by hand: a reading says where somebody lives as
		// `located_in`, which the rules and the map read.
		.filter(
			(row) => row.key !== 'statement' && row.key !== 'lives_in' && row.valueType !== 'boolean'
		)
		.sort((a, b) => a.key.localeCompare(b.key));
	const kinds = await listEntityKindsForUniverse(db, target.universeId);
	const kindIndex = await entityKindIndexForUniverse(db, target.universeId);
	const [firstPredicate, ...otherPredicates] = predicates.map((p) => p.key);
	const [firstKind, ...otherKinds] = kinds.map((k) => k.key);
	if (firstPredicate === undefined || firstKind === undefined) {
		throw new Error('readEntry: the universe has no predicates or no entry kinds');
	}
	const schema = readingSchema([firstPredicate, ...otherPredicates], [firstKind, ...otherKinds]);
	const model = routeModel(await resolveModel(db, 'cheap'), input.modelFactory, input.gateway);
	const head =
		`Predicates (subject, predicate, object):\n${predicates.map(describePredicate).join('\n')}\n\n` +
		`Kinds: ${kinds.map((k) => k.key).join(', ')}\n\n` +
		`The entry: ${[target.entityName, ...target.aliases.map((a) => a.text)].join(' / ')} ` +
		`(${target.kind})\n\n`;
	const all = sentenceSpans(target.body);

	const answers: { batch: SentenceSpan[]; answer: Answer }[] = [];
	let failure: Reading['failure'] = null;
	for (let at = 0; at < sentences.length && !failure; at += SENTENCES_PER_CALL) {
		const batch = sentences.slice(at, at + SENTENCES_PER_CALL);
		try {
			const result = await withUsage(
				db,
				model.resolved,
				{
					userId: input.userId,
					universeId: target.universeId,
					agent: 'indexing',
					operation: input.operation ?? 'reading.extract',
					...(input.requestId !== undefined ? { requestId: input.requestId } : {})
				},
				() =>
					generateObject({
						model: model.languageModel,
						schema,
						system: SYSTEM,
						...(input.signal ? { abortSignal: input.signal } : {}),
						prompt:
							head +
							`Parts of its text, for context only:\n${contextFor(all, batch)}\n\n` +
							'The sentences to read:\n' +
							batch.map((s, i) => `[${i + 1}] ${s.text}`).join('\n')
					}),
				{
					extractUsage: (r) => ({
						inputTokens: r.usage.inputTokens ?? 0,
						outputTokens: r.usage.outputTokens ?? 0
					})
				}
			);
			answers.push({ batch, answer: result.object });
		} catch (error) {
			failure = { error };
		}
	}
	if (answers.length === 0) return { result: null, failure };

	// The entries the answers name, and the entry itself: nothing else of the world is read.
	// With what follows a comma too, which is the name where a title came with it.
	const written = answers
		.flatMap(({ answer }) => [
			...answer.names.map((named) => named.name),
			...answer.claims.flatMap((read) => [read.subject, read.object])
		])
		.flatMap((name) => [name, name.split(', ').at(-1)!]);
	// The entry's own names, and the parts of them the sentences use as names of their own.
	const selfNames = [target.entityName, ...target.aliases.map((alias) => alias.text)];
	const places = new Map<number, string>();
	if (!entityKindAdmitted(['character'], target.kind, kindIndex)) {
		for (const { batch } of answers) {
			for (const span of batch) {
				const place = placeWritten(span.text, selfNames, target.language);
				if (place) places.set(span.start, place);
			}
		}
	}
	const names = await entriesGoingBy(
		db,
		target.universeId,
		[...written.map((name) => stripMentionSyntax(name).trim()), ...places.values()],
		[target.entityId]
	);
	const self = names.find((entry) => entry.id === target.entityId);
	if (!self) throw new Error(`readEntry: entity ${target.entityId} vanished mid-read`);
	// What a new name is checked against: the entries it may be a short way of saying, and who
	// the sentences name as a person, whose title it may be.
	const partly = await entriesNamedPartly(
		db,
		target.universeId,
		written.map((name) => stripMentionSyntax(name).trim())
	);
	const people = [
		...names.filter((entry) => entry.kind === 'character').map((entry) => entry.name),
		...answers.flatMap(({ answer }) =>
			answer.names.filter((named) => named.kind === 'character').map((named) => named.name)
		)
	];
	const longer = wordsOfLongerNames([
		...[...names, ...partly].flatMap((entry) => [
			entry.name,
			...entry.aliases.map((alias) => alias.text)
		]),
		...answers.flatMap(({ answer }) => answer.names.map((named) => named.name)),
		...writtenRuns(target.body)
	]);
	const noNewName = (name: string, sentence: string) =>
		isNoNewName(name, sentence, partly, people, target.language, longer);
	const claims: ReadingResult['claims'] = [];
	const drafts = new Map<string, ReadingDraft>();
	const unresolved: ReadingResult['unresolved'] = [];
	// LOR-2288: a name that opens with the word of a kind says its own, whatever the model says.
	const draft = (written: string, kind: string, sentenceStart: number): ReadingDraft => {
		const led = kindLedName(written);
		const name = led?.name ?? written;
		return {
			name,
			kind: led?.kind ?? kind,
			sentenceStart,
			rationale: READING_DRAFT_RATIONALE[input.locale](name, target.entityName)
		};
	};

	for (const { batch, answer } of answers) {
		for (const named of answer.names) {
			const said = stripMentionSyntax(named.name).trim();
			const span = batch.find((s) => containsWords(s.text, said));
			if (!span) continue;
			const name = withoutTitle(said, span.text, target.language);
			if (!isProperName(name) || entriesNamed(names, name).length > 0) continue;
			if (noNewName(name, span.text)) continue;
			if (!drafts.has(bareNameKey(name))) {
				drafts.set(bareNameKey(name), draft(name, named.kind, span.start));
			}
		}

		for (const read of answer.claims) {
			if (!KEPT.has(read.holds)) continue;
			const span = locateQuote(batch, read.quote, read.sentence);
			const [who, what] = [read.subject, read.object].map((written) => {
				const said = stripMentionSyntax(written).trim();
				return said === SELF
					? selfNames
					: [
							said,
							...entriesNamed(names, said).flatMap((e) => [e.name, ...e.aliases.map((a) => a.text)])
						];
			});
			// A world's own type means what the GM meant by it: no shipped verb renames it, and no
			// claim is renamed into it (LOR-2277).
			const own = predicates.find((p) => p.key === read.predicate)?.universeId != null;
			const checked = span && statedPredicate(own ? '' : read.predicate, span.text, who!, what!);
			const stated = own ? checked === '' && read.predicate : checked;
			let predicate = predicates.find(
				(p) => p.key === stated && (stated === read.predicate || p.universeId === null)
			);
			if (!span || !predicate) continue;

			let subject = endpoint(read.subject, span, self, names, target.language);
			const literal =
				predicate.objectKind === 'literal'
					? literalFrom(read.object, span, predicate, target.language)
					: null;
			let object =
				predicate.objectKind === 'literal'
					? null
					: endpoint(
							read.object,
							span,
							self,
							names,
							target.language,
							// Where the sentence says in what, and it is not the entry itself.
							CONTAINMENT.has(predicate.key) ? places.get(span.start) : undefined
						);
			if (!subject || (predicate.objectKind === 'literal' ? !literal : !object)) continue;
			if (
				predicate.key === 'status' &&
				!isStateValue(String(literal!.value), span.text, target.language)
			) {
				continue;
			}
			// A claim about a word that is no name waits for no entry.
			if ([subject, object].some((end) => end?.type === 'new' && noNewName(end.name, span.text))) {
				continue;
			}

			// A place inside a place, said as `located in` (LOR-2188). Its object is a place
			// there, so a name with no entry yet is one too.
			if (subject.type === 'entry' && object) {
				predicate = placeInPlace(
					predicate,
					predicates,
					subject.entry.kind,
					object.type === 'entry' ? object.entry.kind : 'place',
					kindIndex
				);
			}

			// Ownership is sometimes written from the thing's end ("the key owns Ana" for "it
			// belongs to Ana"): an item owns nothing, so it is the owned one. Only there, since any
			// other claim its kinds refuse may have the wrong predicate, not the wrong direction.
			if (
				(predicate.key === 'owns' || predicate.key === 'keeps') &&
				subject?.type === 'entry' &&
				entityKindAdmitted(['item'], subject.entry.kind, kindIndex) &&
				object &&
				(object.type !== 'entry' ||
					entityKindAdmitted(predicate.allowedFrom, object.entry.kind, kindIndex))
			) {
				[subject, object] = [object, subject];
			}
			// "Works for Corr" written as the worker employing Corr, and a group written as a
			// member of its member.
			if (
				object &&
				((predicate.key === 'employs' && isEmployer(span.text, what!)) ||
					(predicate.key === 'member_of' &&
						subject.type === 'entry' &&
						object.type === 'entry' &&
						entityKindAdmitted(predicate.allowedTo, subject.entry.kind, kindIndex) &&
						entityKindAdmitted(predicate.allowedFrom, object.entry.kind, kindIndex)))
			) {
				[subject, object] = [object, subject];
			}

			let waiting = false;
			for (const [end, admitted] of [
				[subject, predicate.allowedFrom],
				[object, predicate.allowedTo]
			] as const) {
				if (!end || end.type === 'entry') continue;
				waiting = true;
				unresolved.push({ sentenceStart: span.start, name: end.name });
				if (end.type === 'ambiguous') continue;
				const key = bareNameKey(end.name);
				const known = drafts.get(key);
				// The predicate says what the new entry can be, when the model's kind cannot.
				if (!known) drafts.set(key, draft(end.name, admitted[0]!, span.start));
				else if (!kindLedName(known.name) && !entityKindAdmitted(admitted, known.kind, kindIndex))
					known.kind = admitted[0]!;
			}
			if (waiting || subject.type !== 'entry' || (object && object.type !== 'entry')) continue;

			const violations = validateClaim(
				{
					subjectKind: subject.entry.kind,
					objectEntityKind: object?.entry.kind ?? null,
					objectLiteral: literal,
					selfLoop: object?.entry.id === subject.entry.id
				},
				predicate,
				kindIndex
			);
			if (violations.length > 0) continue;
			// "dead and buried" is one state said twice, and the second would raise a flag against
			// the first. Only words joined like that are one: "dead but alive" is a contradiction the
			// GM should see, and "missing for years, now dead" is a change.
			if (predicate.key === 'status') {
				const value = String(literal!.value);
				const same = claims.findIndex(
					(made) =>
						made.sentenceStart === span.start &&
						made.predicateId === predicate.id &&
						made.subjectEntityId === subject.entry.id &&
						(joined(span.text, String(made.objectLiteral!.value), value) ||
							joined(span.text, value, String(made.objectLiteral!.value)))
				);
				// The one the sentence leads with is kept.
				if (same >= 0) {
					if (joined(span.text, String(claims[same]!.objectLiteral!.value), value)) continue;
					claims.splice(same, 1);
				}
			}
			claims.push({
				sentenceStart: span.start,
				subjectEntityId: subject.entry.id,
				predicateId: predicate.id,
				objectEntityId: object?.entry.id ?? null,
				objectLiteral: literal
			});
		}
	}

	return {
		result: {
			sentenceStarts: answers.flatMap(({ batch }) => batch.map((s) => s.start)),
			claims,
			drafts: [...drafts.values()],
			unresolved,
			model: { provider: model.resolved.provider, modelId: model.resolved.modelId }
		},
		failure
	};
}

function describePredicate(predicate: Predicate): string {
	const object =
		predicate.objectKind === 'entity'
			? predicate.allowedTo.join(' or ')
			: `a value (${predicate.valueType})`;
	return `- ${predicate.key}: "A ${predicate.label} B", A is ${predicate.allowedFrom.join(' or ')}, B is ${object}`;
}

/** The sentence a quote is in: the numbered one when it holds it, else the only one that does. */
function locateQuote(batch: SentenceSpan[], quote: string, sentence: number): SentenceSpan | null {
	const key = nameKey(quote);
	if (key === '') return null;
	const holds = batch.filter((span) => nameKey(span.text).includes(key));
	const numbered = batch[sentence - 1];
	if (numbered && holds.includes(numbered)) return numbered;
	return holds.length === 1 ? holds[0]! : null;
}

/** Whether `words` stand in `text` as words of their own, and not inside a longer one. */
function containsWords(text: string, words: string): boolean {
	const key = nameKey(words).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return (
		key !== '' && new RegExp(`(?<![\\p{L}\\p{N}])${key}(?![\\p{L}\\p{N}])`, 'u').test(nameKey(text))
	);
}

/** A name starts somewhere with a capital, or is written in a script that has none. */
function isProperName(name: string): boolean {
	return name !== '' && (name !== name.toLowerCase() || name === name.toUpperCase());
}

type Endpoint =
	| { type: 'entry'; entry: ReadableName }
	| { type: 'new'; name: string }
	| { type: 'ambiguous'; name: string };

/** Whether the sentence writes `first` and then `second` with only "and" between them. */
function joined(sentence: string, first: string, second: string): boolean {
	const escaped = (words: string) => nameKey(words).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return new RegExp(
		`(?<![\\p{L}\\p{N}])${escaped(first)} (?:and|e|ed) ${escaped(second)}(?![\\p{L}\\p{N}])`,
		'u'
	).test(nameKey(sentence));
}

/** Who a subject or object is. The entry itself needs no mention; anything else has to be named
 * in the sentence, and only a name one entry goes by is that entry. */
function endpoint(
	written: string,
	span: SentenceSpan,
	self: ReadableName,
	names: ReadableName[],
	language: string | null,
	/** A part of the entry's name the sentence uses as another's: what the entry is not. */
	elsewhere?: string
): Endpoint | null {
	const wrote = withoutTitle(stripMentionSyntax(written).trim(), span.text, language);
	const meant = wrote === SELF || entriesNamed(names, wrote).some((entry) => entry.id === self.id);
	const name = meant && elsewhere ? elsewhere : wrote;
	if (name === SELF) return { type: 'entry', entry: self };
	const matches = entriesNamed(names, name);
	// The entry is meant without its name standing in the sentence, but only when nothing else
	// goes by what the model wrote.
	if (matches.length === 1 && matches[0]!.id === self.id) return { type: 'entry', entry: self };
	// A name the sentence writes another way ("[[The Gilded Rat|the Rat]]", an alias) is still
	// that entry's.
	const goesBy =
		matches.length === 1 ? [matches[0]!.name, ...matches[0]!.aliases.map((a) => a.text)] : [];
	if (![name, ...goesBy].some((said) => containsWords(span.text, said))) return null;
	if (matches.length === 1) return { type: 'entry', entry: matches[0]! };
	if (matches.length > 1) return { type: 'ambiguous', name };
	return isProperName(name) ? { type: 'new', name } : null;
}

/** The value of a claim, cut from the sentence itself so that it is the GM's own words. */
function literalFrom(
	written: string,
	span: SentenceSpan,
	predicate: Predicate,
	language: string | null
): ClaimLiteral | null {
	const words = stripMentionSyntax(written).trim();
	if (!containsWords(span.text, words)) return null;
	const sentence = stripMentionSyntax(span.text).replace(/\s+/g, ' ');
	const at = sentence
		.replace(/\u2019/g, "'")
		.toLowerCase()
		.indexOf(nameKey(words));
	const value = sentence.slice(at, at + nameKey(words).length);
	const lang = language ?? detectLanguage(span.text);
	if (predicate.valueType === 'number') {
		// A piece of a longer number is not the number the sentence says.
		if (
			/\d[.,\u00a0\u202f]$/.test(sentence.slice(0, at)) ||
			/^[.,]\d/.test(sentence.slice(at + value.length))
		) {
			return null;
		}
		const number = readNumber(value, lang);
		return number === null ? null : { value: number };
	}
	return lang ? { value, lang } : { value };
}

/** A number as `lang` writes it, or null when its separator could mean either thing. */
function readNumber(written: string, lang: string | null): number | null {
	if (/^-?\d+$/.test(written)) return Number(written);
	if (lang === null) {
		return /^-?\d+[.,]\d+$/.test(written) && !/[.,]\d{3}$/.test(written)
			? Number(written.replace(',', '.'))
			: null;
	}
	const parts = new Intl.NumberFormat(lang).formatToParts(12345.6);
	const group = parts.find((part) => part.type === 'group')!.value;
	const decimal = parts.find((part) => part.type === 'decimal')!.value;
	const literally = (separator: string) => separator.replace(/[.\s]/, '\\$&');
	const shape = new RegExp(
		`^-?(\\d{1,3}(${literally(group)}\\d{3})+|\\d+)(${literally(decimal)}\\d+)?$`
	);
	if (!shape.test(written)) return null;
	return Number(written.replaceAll(group, '').replace(decimal, '.'));
}
