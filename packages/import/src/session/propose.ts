/**
 * LOR-1321: a reading becomes proposals, and nothing else (guardrail 1): the recap for the session
 * entry, what is new, what changed, each with its quoted words (guardrail 3). What the players
 * learned is only suggested, unticked; what only the GM knows goes in a GM note.
 */
import {
	and,
	createProposalPlan,
	eq,
	listEntityKindsForUniverse,
	sql,
	uniqueEntitySlug,
	type CreateProposalPlanCandidate,
	type Db
} from '@canonry/db';
import { entity, proposal, type TranscriptLine } from '@canonry/db/schema';
import {
	aliasTexts,
	contractArticles,
	readAliases,
	stripSecretsForPlayers,
	withoutArticle,
	type EntityAlias
} from '@canonry/lang';
import { normalizeForMatching, oneLineSummary } from '../matching.js';
import { sameThing } from '../same-thing.js';
import type { Reading, ReadingEntry, ReadingInput } from './reading.js';

export interface WorldEntry {
	id: string;
	name: string;
	aliases: EntityAlias[];
	kind: string;
	body: string;
	gmOnly: boolean;
}

export interface World {
	kinds: string[];
	entries: WorldEntry[];
}

export interface SessionEntry {
	id: string;
	name: string;
	body: string;
	ordinal: number | null;
}

/** The world's entries the reading knows, sessions apart. */
export async function worldOf(db: Db, universeId: string): Promise<World> {
	const kinds = await listEntityKindsForUniverse(db, universeId);
	const byId = new Map(kinds.map((kind) => [kind.id, kind]));
	const isSession = (kindId: string): boolean => {
		for (let kind = byId.get(kindId); kind; kind = byId.get(kind.parentId ?? '')) {
			if (kind.key === 'session') return true;
		}
		return false;
	};
	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			aliases: entity.aliases,
			kindId: entity.kindId,
			body: entity.body,
			visibility: entity.visibility
		})
		.from(entity)
		.where(eq(entity.universeId, universeId))
		.orderBy(entity.name);
	return {
		kinds: kinds.filter((kind) => !isSession(kind.id)).map((kind) => kind.key),
		entries: rows
			.filter((row) => !isSession(row.kindId))
			.map((row) => ({
				id: row.id,
				name: row.name,
				aliases: readAliases(row.aliases),
				kind: byId.get(row.kindId)!.key,
				body: row.body,
				gmOnly: row.visibility === 'gm_only'
			}))
	};
}

const spoken = (text: string) => ` ${normalizeForMatching(text)} `;

/**
 * The name to write an entry by in a recap: the alias in the recap's language when the table said
 * it more than the entry's own name, which is what tells a translation ("Il Ratto Dorato") from a
 * nickname nobody used.
 */
export function nameIn(
	entry: Pick<WorldEntry, 'name' | 'aliases'>,
	language: string,
	said: string
): string {
	const times = (text: string, name: string) => text.split(spoken(withoutArticle(name))).length - 1;
	let chosen = entry.name;
	let most = times(said, entry.name);
	// "the Hand" is not said by saying "the Brackish Hand".
	const rest = said.split(spoken(withoutArticle(entry.name))).join(' ');
	for (const alias of entry.aliases) {
		if (alias.language !== language) continue;
		const count = times(rest, alias.text);
		if (count > most) [chosen, most] = [alias.text, count];
	}
	return chosen;
}

export function readingEntries(
	world: World,
	language: string,
	transcript: readonly Pick<TranscriptLine, 'text'>[]
): ReadingEntry[] {
	const said = spoken(transcript.map((line) => line.text).join(' '));
	return world.entries.map((entry) => {
		const name = nameIn(entry, language, said);
		return {
			name,
			otherNames: [entry.name, ...aliasTexts(entry.aliases)].filter((other) => other !== name),
			kind: entry.kind,
			// What is secret stays out of what the recap is written from.
			summary: entry.gmOnly ? '' : (oneLineSummary(stripSecretsForPlayers(entry.body), 120) ?? '')
		};
	});
}

export function timeOf(ms: number): string {
	const total = Math.floor(ms / 1000);
	const hours = Math.floor(total / 3600);
	const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
	const seconds = String(total % 60).padStart(2, '0');
	return hours ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}

const WORDS = {
	en: {
		session: 'Session',
		voice: 'Voice',
		recap: 'Recap',
		planSummary: 'What the recording of this session says.',
		recapWhy: 'Recap of the session, written from its recording.',
		newWhy: 'Came up in this session.',
		nearWhy: 'Came up in this session under a name close to one you have. Is it the same?',
		changeWhy: 'Changed in this session.'
	},
	it: {
		session: 'Sessione',
		voice: 'Voce',
		recap: 'Riassunto',
		planSummary: 'Quello che dice la registrazione di questa sessione.',
		recapWhy: 'Riassunto della sessione, scritto dalla sua registrazione.',
		newWhy: 'È comparso in questa sessione.',
		nearWhy: 'È comparso in questa sessione con un nome vicino a uno che hai. È la stessa cosa?',
		changeWhy: 'È cambiato in questa sessione.'
	}
} as const;

/** The transcript as the reading sees it: numbered lines, voices by their names. */
export function numberedLines(
	transcript: readonly TranscriptLine[],
	voices: Record<string, string>,
	language: 'it' | 'en'
): ReadingInput['lines'] {
	return transcript.map((line, at) => ({
		number: at + 1,
		at: timeOf(line.startMs),
		who:
			voices[line.voice] ??
			(/^\d+$/.test(line.voice) ? `${WORDS[language].voice} ${line.voice}` : line.voice || '?'),
		text: line.text
	}));
}

/** How alike two names are, from 0 to 1, by the letters to change. */
export function likeness(a: string, b: string): number {
	const left = normalizeForMatching(a);
	const right = normalizeForMatching(b);
	if (!left || !right) return 0;
	let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
	for (let i = 1; i <= left.length; i++) {
		const row = [i];
		for (let j = 1; j <= right.length; j++) {
			const cost = left[i - 1] === right[j - 1] ? 0 : 1;
			row.push(Math.min(row[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost));
		}
		previous = row;
	}
	return 1 - previous[right.length]! / Math.max(left.length, right.length);
}

// The speech study's likeness (docs/models.md): "Brann" is near "Bram". Asking costs a tap.
const NEAR = 0.6;

const key = (name: string) => normalizeForMatching(withoutArticle(name));

function indexOf(world: World): Map<string, WorldEntry> {
	const found = new Map<string, WorldEntry>();
	for (const entry of world.entries) {
		for (const name of [entry.name, ...aliasTexts(entry.aliases)]) {
			if (!found.has(key(name))) found.set(key(name), entry);
		}
	}
	return found;
}

/** The entries a new name may be another spelling or short form of. */
function nearTo(name: string, kind: string, world: World): string[] {
	const same = sameThing(
		{ name, aliases: [], context: { type: kind, summary: null, sourceSentence: null } },
		world.entries
			.filter((entry) => entry.kind === kind)
			.map((entry) => ({ id: entry.id, name: entry.name, aliases: aliasTexts(entry.aliases) }))
	);
	const near = world.entries.filter((entry) =>
		[entry.name, ...aliasTexts(entry.aliases)].some((other) => likeness(name, other) >= NEAR)
	);
	return [
		...new Set([
			...(same.certain ? [same.certain] : []),
			...same.likely,
			...near.map((entry) => entry.id)
		])
	].slice(0, 3);
}

/** What earlier sessions proposed under a new name and how the GM answered: "not canon" is kept,
 * and one still waiting is not filed twice. "Same" and "different" need no memory of their own:
 * the name is then an entry's name or alias. */
async function answeredNames(db: Db, universeId: string): Promise<Set<string>> {
	const rows = await db
		.select({ name: sql<string>`${proposal.patch} ->> 'name'` })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.origin, 'session'),
				eq(proposal.kind, 'draft_entity'),
				sql`${proposal.outcome} in ('rejected', 'pending')`
			)
		);
	return new Set(rows.flatMap((row) => (row.name ? [key(row.name)] : [])));
}

export interface Quote {
	atMs: number;
	who: string;
	text: string;
}

export interface Item {
	text: string;
	atMs: number;
	entryIds: string[];
	quotes: Quote[];
}

/** What the screens show of a reading. Nothing in it is applied. */
export interface ReadingView {
	recap: Item[];
	/** What the players learned, suggested for revelation: never ticked for the GM. */
	reveals: (Item & { ticked: false })[];
	gmOnly: Item[];
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A model's text as one line that can neither open nor close a GM block. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').replace(/:{3,}/g, ':').trim();

function plain(reading: Reading): Reading {
	return JSON.parse(
		JSON.stringify(reading, (_key, value) => (typeof value === 'string' ? oneLine(value) : value))
	) as Reading;
}

/** `sentence` with the first naming of each entry made a mention. */
function mentioned(sentence: string, entries: readonly WorldEntry[]): string {
	let text = sentence.replaceAll('[[', '').replaceAll(']]', '');
	for (const entry of entries) {
		const names = [entry.name, ...aliasTexts(entry.aliases)].sort((a, b) => b.length - a.length);
		for (const name of names) {
			const at = new RegExp(
				`(?<![\\p{L}\\p{N}\\[])${escape(name)}(?![\\p{L}\\p{N}\\]])`,
				'iu'
			).exec(text);
			if (!at) continue;
			// Not inside a mention already made ("Sable" of "Sable Reach").
			const open = text.lastIndexOf('[[', at.index);
			if (open !== -1 && text.indexOf(']]', open) >= at.index) continue;
			text = `${text.slice(0, at.index)}[[${at[0]}]]${text.slice(at.index + at[0].length)}`;
			break;
		}
	}
	return text;
}

// A reading can say one secret twice, as an entry's note and as its change: written once.
const gmBlock = (lines: readonly string[]) =>
	lines.length
		? `:::gmnote\n${[...new Set(lines)].map((line) => `- ${line}`).join('\n')}\n:::`
		: '';

const joined = (...parts: string[]) => parts.filter(Boolean).join('\n\n');

/** What was said of one entry, the part the players did not hear apart. */
interface Said {
	open: string[];
	hidden: string[];
	lines: number[];
}

export interface WriteProposalsInput {
	universeId: string;
	session: SessionEntry | null;
	language: 'it' | 'en';
	world: World;
	reading: Reading;
	lines: ReadingInput['lines'];
	transcript: readonly TranscriptLine[];
	provider: string;
	modelId: string;
	/** Which recording of its session this is, from one. */
	part: number;
}

/** The heading of a recording's recap: a second recording of one session has its own part. */
function recapHeading(word: string, part: number, body: string): string {
	let at = part;
	const heading = () => (at > 1 ? `${word} ${at}` : word);
	while (new RegExp(`^## ${heading()}[ \\t]*$`, 'm').test(body)) at++;
	return heading();
}

export async function writeProposals(
	db: Db,
	input: WriteProposalsInput
): Promise<{ planId: string | null; view: ReadingView }> {
	const { universeId, session, language, world } = input;
	const reading = plain(input.reading);
	const words = WORDS[language];
	// The model writes "al Il Ratto Dorato": Italian joins the two. A mention still finds its
	// entry without the article.
	const prose = (text: string) => (language === 'it' ? contractArticles(text) : text);
	const sessionLabel = session?.ordinal
		? `${words.session} ${session.ordinal}`
		: (session?.name ?? words.session);
	const index = indexOf(world);
	const entriesNamed = (names: readonly string[]) => [
		...new Set(names.flatMap((name) => index.get(key(name)) ?? []))
	];

	const quotesOf = (numbers: readonly number[]): Quote[] =>
		[...new Set(numbers)].flatMap((number) => {
			const line = input.lines[number - 1];
			return line
				? [{ atMs: input.transcript[number - 1]!.startMs, who: line.who, text: line.text }]
				: [];
		});
	const evidenceOf = (quotes: readonly Quote[]) =>
		[...new Map(quotes.map((quote) => [quote.atMs, quote])).values()].slice(0, 30).map((quote) => ({
			kind: 'source_quote' as const,
			source: `${sessionLabel}, ${timeOf(quote.atMs)}, ${quote.who}`,
			quote: quote.text,
			verified: true
		}));
	const item = (text: string, names: readonly string[], numbers: readonly number[]): Item => {
		const quotes = quotesOf(numbers);
		return {
			text: prose(text),
			atMs: quotes[0]?.atMs ?? 0,
			entryIds: entriesNamed(names).map((entry) => entry.id),
			quotes
		};
	};

	// Guardrail 3: an item that quotes nothing said is not proposed.
	const said = <T extends { lines: number[] }>(items: readonly T[]) =>
		items.filter((one) => quotesOf(one.lines).length > 0);
	const recap = said(reading.recap);
	const gmOnly = said(reading.gm_only);
	const view: ReadingView = {
		recap: recap.map((one) => item(one.sentence, one.entries, one.lines)),
		reveals: said(reading.players_learned).map((one) => ({
			...item(one.fact, one.entries, one.lines),
			ticked: false
		})),
		gmOnly: gmOnly.map((one) => item(one.fact, one.entries, one.lines))
	};

	const answered = await answeredNames(db, universeId);
	const newEntries = new Map<string, Said & { raw: Reading['new_entries'][number] }>();
	for (const raw of said(reading.new_entries)) {
		const name = raw.name.trim();
		if (!name || index.has(key(name)) || answered.has(key(name))) continue;
		newEntries.set(key(name), {
			raw: { ...raw, name },
			open: raw.note.trim() ? [prose(raw.note.trim())] : [],
			hidden: raw.gm_note.trim() ? [prose(raw.gm_note.trim())] : [],
			lines: [...raw.lines]
		});
	}

	const changes = new Map<string, Said & { entry: WorldEntry }>();
	const unfiled: { text: string; lines: number[] }[] = [];
	for (const change of said(reading.changes)) {
		const existing = index.get(key(change.entry));
		let target: Said | undefined = newEntries.get(key(change.entry));
		if (existing) {
			let grouped = changes.get(existing.id);
			if (!grouped) {
				changes.set(existing.id, (grouped = { entry: existing, open: [], hidden: [], lines: [] }));
			}
			target = grouped;
		}
		const detail = prose(change.detail.trim());
		const gmDetail = prose(change.gm_detail.trim());
		if (!target) {
			unfiled.push({
				text: `${change.entry}: ${[detail, gmDetail].filter(Boolean).join(' ')}`,
				lines: change.lines
			});
			continue;
		}
		if (detail) target.open.push(detail);
		if (gmDetail) target.hidden.push(gmDetail);
		target.lines.push(...change.lines);
	}

	const candidates: CreateProposalPlanCandidate[] = [];
	const add = (candidate: Omit<CreateProposalPlanCandidate, 'rank'>) =>
		candidates.push({ ...candidate, rank: candidates.length });

	// Identity questions first: the other cards lean on them.
	const drafts = [...newEntries.values()].map((draft) => ({
		...draft,
		kind: world.kinds.includes(draft.raw.kind) ? draft.raw.kind : 'character'
	}));
	const near = new Map(drafts.map((draft) => [draft, nearTo(draft.raw.name, draft.kind, world)]));
	drafts.sort((a, b) => Number(near.get(b)!.length > 0) - Number(near.get(a)!.length > 0));
	const slugs = new Set<string>();
	for (const draft of drafts) {
		const ambiguous = near.get(draft)!;
		const root = await uniqueEntitySlug(db, universeId, draft.raw.name);
		let slug = root;
		for (let n = 2; slugs.has(slug); n++) slug = `${root}-${n}`;
		slugs.add(slug);
		const evidence = evidenceOf(quotesOf(draft.lines));
		const secretOnly = draft.open.length === 0 && draft.hidden.length > 0;
		add({
			kind: 'draft_entity',
			targetEntityId: null,
			rationale: ambiguous.length ? words.nearWhy : words.newWhy,
			evidence: ambiguous.length ? { items: evidence, ambiguousCandidateIds: ambiguous } : evidence,
			patch: {
				type: draft.kind,
				name: draft.raw.name,
				slug,
				aliases: draft.raw.aliases
					.map((alias) => alias.trim())
					.filter((alias) => alias && alias !== draft.raw.name && !index.has(key(alias)))
					.slice(0, 5)
					.map((text) => ({ text, language: null })),
				body: joined(draft.open.join('\n\n'), gmBlock(draft.hidden)),
				language,
				...(secretOnly ? { visibility: 'gm_only' } : {})
			}
		});
	}

	const hiddenNotes = [...view.gmOnly.map((one) => one.text), ...unfiled.map((one) => one.text)];
	if (session && (view.recap.length > 0 || hiddenNotes.length > 0)) {
		const told = recap
			.map((one) => `- ${prose(mentioned(one.sentence, entriesNamed(one.entries)))}`)
			.join('\n');
		const after = joined(
			session.body.trimEnd(),
			told ? `## ${recapHeading(words.recap, input.part, session.body)}\n\n${told}` : '',
			gmBlock(hiddenNotes)
		);
		add({
			kind: 'update',
			targetEntityId: session.id,
			rationale: words.recapWhy,
			evidence: evidenceOf([
				...view.recap.flatMap((one) => one.quotes),
				...view.gmOnly.flatMap((one) => one.quotes),
				...unfiled.flatMap((one) => quotesOf(one.lines))
			]),
			patch: { summary: words.recapWhy, before: session.body, after, language }
		});
	}

	for (const change of changes.values()) {
		if (change.open.length + change.hidden.length === 0) continue;
		const dated = (detail: string) => `${sessionLabel}: ${detail}`;
		add({
			kind: 'update',
			targetEntityId: change.entry.id,
			rationale: words.changeWhy,
			evidence: evidenceOf(quotesOf(change.lines)),
			patch: {
				summary: change.open.concat(change.hidden).join(' '),
				before: change.entry.body,
				after: joined(
					change.entry.body.trimEnd(),
					change.open.map(dated).join('\n\n'),
					gmBlock(change.hidden.map(dated))
				)
			}
		});
	}

	if (candidates.length === 0) return { planId: null, view };
	const { plan } = await createProposalPlan(db, {
		universeId,
		trigger: 'tool',
		origin: 'session',
		triggerEntityId: session?.id ?? null,
		summary: words.planSummary,
		status: 'spent',
		candidateCap: null,
		estimatedCredits: 0,
		locale: language,
		candidates
	});
	await db
		.update(proposal)
		.set({ provider: input.provider, modelId: input.modelId })
		.where(eq(proposal.planId, plan.id));
	return { planId: plan.id, view };
}
