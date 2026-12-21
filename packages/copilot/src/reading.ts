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
 * so a removed sentence takes its claims with it.
 */
import { resolveModel, withUsage } from '@canonry/ai';
import {
	applyReading,
	entityKindIndexForUniverse,
	eq,
	isNull,
	listEntityKindsForUniverse,
	or,
	readableNames,
	readableSentences,
	readingTarget,
	sentenceHash,
	type ApplyReadingOutcome,
	type Db,
	type ReadableName,
	type ReadingDraft,
	type ReadingResult,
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
	nameKey,
	stripMentionSyntax,
	type Locale,
	type SentenceSpan
} from '@canonry/lang';
import { generateObject } from 'ai';
import { z } from 'zod';
import { routeModel, type GatewayWrapper, type ModelFactory } from './models.js';
import { AiDisabledError, requireAiEnabled } from './propagate.js';
import { READING_DRAFT_RATIONALE } from './speech.js';

/** Sentences per model call: keeps the answer of a long entry inside one output. */
const SENTENCES_PER_CALL = 40;
/** The entry's own token for "this entry" in the model's answer. */
const SELF = '@self';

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

type Predicate = typeof relationType.$inferSelect;

export async function readEntry(input: ReadEntryInput): Promise<ReadEntryResult> {
	const { db, locale } = input;
	const target = await readingTarget(db, input.entityId);
	if (!target) return { status: 'no-change' };
	const withoutModel = () => applyReading(db, { target, result: null, locale });

	try {
		await requireAiEnabled(db, input.universeId);
	} catch (err) {
		if (!(err instanceof AiDisabledError)) throw err;
		await withoutModel();
		return { status: 'ai-disabled' };
	}

	const names = await readableNames(db, target.universeId);
	const sentences = unreadSentences(target, names);
	let result: ReadingResult = {
		sentenceStarts: [],
		claims: [],
		drafts: [],
		unresolved: [],
		model: null
	};
	if (sentences.length > 0) {
		try {
			result = await readSentences(input, target, names, sentences);
		} catch (err) {
			// The sentences stay unread, and the claims of the ones that went go all the same.
			await withoutModel();
			throw err;
		}
	}
	return applyReading(db, { target, result, locale });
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
	return readableSentences(target.body).filter((span) => {
		const hash = sentenceHash(span.text);
		const left = read.get(hash) ?? 0;
		if (left > 0) read.set(hash, left - 1);
		return left === 0 || nowNamed.has(hash);
	});
}

function readingSchema(predicateKeys: [string, ...string[]], kindKeys: [string, ...string[]]) {
	// Every property required: structured output refuses an optional one (`ask-propose.ts`).
	return z.object({
		claims: z.array(
			z.object({
				sentence: z.number().int(),
				quote: z.string(),
				subject: z.string(),
				predicate: z.enum(predicateKeys),
				object: z.string()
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
	}[];
	names: { name: string; kind: string }[];
}

const SYSTEM =
	'You read sentences of a tabletop RPG wiki entry, written by the game master in any ' +
	'language, and report what they state as structured claims. Report only what a sentence ' +
	'itself states as true of the world: nothing negated, asked, hypothetical, planned, rumoured ' +
	'or merely believed, and nothing you know or infer from elsewhere. When in doubt, leave it out.\n' +
	'For each claim give the number of the sentence it is in, a quote copied exactly from that ' +
	`sentence, the predicate key, the subject and the object. Write ${SELF} for the entry itself, ` +
	'including a pronoun or an implied subject that refers to it. Write any other subject or ' +
	'object as the name is written in that sentence, not translated; if the sentence does not ' +
	'name it, leave the claim out. For a predicate that takes a value, the object is the words of ' +
	'the sentence, copied exactly and not translated.\n' +
	'In names, list every proper name of a person, place, group, item or event that the ' +
	'sentences mention, as written, with its kind. Common nouns are not names.';

async function readSentences(
	input: ReadEntryInput,
	target: ReadingTarget,
	names: ReadableName[],
	sentences: SentenceSpan[]
): Promise<ReadingResult> {
	const { db } = input;
	const predicates = (
		await db
			.select()
			.from(relationType)
			.where(or(isNull(relationType.universeId), eq(relationType.universeId, target.universeId)))
	)
		// `statement` would be the sentence itself, and a yes or no is never words of it.
		.filter((row) => row.key !== 'statement' && row.valueType !== 'boolean')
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
		`(${target.kind})\n\nIts whole text, for context only:\n${target.body}\n\n` +
		'The sentences to read:\n';

	const answers: { batch: SentenceSpan[]; answer: Answer }[] = [];
	for (let at = 0; at < sentences.length; at += SENTENCES_PER_CALL) {
		const batch = sentences.slice(at, at + SENTENCES_PER_CALL);
		const result = await withUsage(
			db,
			model.resolved,
			{
				userId: input.userId,
				universeId: target.universeId,
				agent: 'indexing',
				operation: 'reading.extract',
				...(input.requestId !== undefined ? { requestId: input.requestId } : {})
			},
			() =>
				generateObject({
					model: model.languageModel,
					schema,
					system: SYSTEM,
					prompt: head + batch.map((s, i) => `[${i + 1}] ${s.text}`).join('\n')
				}),
			{
				extractUsage: (r) => ({
					inputTokens: r.usage.inputTokens ?? 0,
					outputTokens: r.usage.outputTokens ?? 0
				})
			}
		);
		answers.push({ batch, answer: result.object });
	}

	const self = names.find((entry) => entry.id === target.entityId);
	if (!self) throw new Error(`readEntry: entity ${target.entityId} vanished mid-read`);
	const claims: ReadingResult['claims'] = [];
	const drafts = new Map<string, ReadingDraft>();
	const unresolved: ReadingResult['unresolved'] = [];
	const draft = (name: string, kind: string, sentenceStart: number): ReadingDraft => ({
		name,
		kind,
		sentenceStart,
		rationale: READING_DRAFT_RATIONALE[input.locale](name, target.entityName)
	});

	for (const { batch, answer } of answers) {
		for (const named of answer.names) {
			const name = stripMentionSyntax(named.name).trim();
			const span = batch.find((s) => containsWords(s.text, name));
			if (!span || !isProperName(name) || entriesNamed(names, name).length > 0) continue;
			if (!drafts.has(nameKey(name))) {
				drafts.set(nameKey(name), draft(name, named.kind, span.start));
			}
		}

		for (const read of answer.claims) {
			const span = locateQuote(batch, read.quote, read.sentence);
			const predicate = predicates.find((p) => p.key === read.predicate);
			if (!span || !predicate) continue;

			const subject = endpoint(read.subject, span, self, names);
			const literal =
				predicate.objectKind === 'literal'
					? literalFrom(read.object, span, predicate, target.language)
					: null;
			const object =
				predicate.objectKind === 'literal' ? null : endpoint(read.object, span, self, names);
			if (!subject || (predicate.objectKind === 'literal' ? !literal : !object)) continue;

			let waiting = false;
			for (const [end, admitted] of [
				[subject, predicate.allowedFrom],
				[object, predicate.allowedTo]
			] as const) {
				if (!end || end.type === 'entry') continue;
				waiting = true;
				unresolved.push({ sentenceStart: span.start, name: end.name });
				if (end.type === 'ambiguous') continue;
				const key = nameKey(end.name);
				const known = drafts.get(key);
				// The predicate says what the new entry can be, when the model's kind cannot.
				if (!known) drafts.set(key, draft(end.name, admitted[0]!, span.start));
				else if (!entityKindAdmitted(admitted, known.kind, kindIndex)) known.kind = admitted[0]!;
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
		sentenceStarts: sentences.map((s) => s.start),
		claims,
		drafts: [...drafts.values()],
		unresolved,
		model: { provider: model.resolved.provider, modelId: model.resolved.modelId }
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

/** Who a subject or object is. The entry itself needs no mention; anything else has to be named
 * in the sentence, and only a name one entry goes by is that entry. */
function endpoint(
	written: string,
	span: SentenceSpan,
	self: ReadableName,
	names: ReadableName[]
): Endpoint | null {
	const name = stripMentionSyntax(written).trim();
	if (name === SELF || entriesNamed([self], name).length === 1) {
		return { type: 'entry', entry: self };
	}
	if (!containsWords(span.text, name)) return null;
	const matches = entriesNamed(names, name);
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
	if (predicate.valueType === 'number') {
		const number = Number(value.replace(',', '.'));
		return Number.isFinite(number) ? { value: number } : null;
	}
	const lang = language ?? detectLanguage(span.text);
	return lang ? { value, lang } : { value };
}
