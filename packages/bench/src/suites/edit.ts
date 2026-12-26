/**
 * One edit to one entry, through what a save runs: `saveEntityBody`, then the four engines of the
 * canon-save job in its order (reading and index, then the propagation plan and the audit), with
 * the flags the rules raise. Two cases per edit:
 *
 * - `<edit>/save`: the entries planned against the ones the edit should and should not reach, the
 *   contradictions flagged, and what the GM waits for against what runs behind;
 * - `<edit>/draft`: the drafts of the first planned entries, as the GM asks for them, judged
 *   against what the edit supports, and against what a player would read of a secret.
 *
 * Nothing is accepted, so no other entry may change, no claim that was there may change unless it
 * was read from the edited entry, and none may appear that is not read from it or derived. The
 * world is put back before the next edit.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { createEmbeddingModel, readGatewayCredentials } from '@canonry/ai';
import { generatePlanDiffs, readEntry, semanticDiff } from '@canonry/copilot';
import { and, desc, eq, isNull, refreshDerivedClaims, saveEntityBody, type Db } from '@canonry/db';
import {
	claim,
	entity,
	entryReading,
	proposal,
	proposalPlan,
	relationType,
	revision
} from '@canonry/db/schema';
import { valdoriaReach } from '@canonry/eval';
import { aliasTexts, stripSecretsForPlayers, type Locale } from '@canonry/lang';
import { z } from 'zod';
import {
	runAuditEngine,
	runIndexEngine,
	runPropagationEngine,
	runReadingEngine,
	type EngineRunInput
} from '../../../../apps/web/src/lib/server/jobs/canon-save-engines.js';
import { judge } from '../critics.js';
import { scoreTargets } from '../edit-score.js';
import { topUpCredits } from '../fixture.js';
import { labelsFile, readLabels } from '../labels.js';
import { flatten } from '../pages.js';
import { defineSuite, type BenchContext, type Metrics, type Tier, type World } from '../suite.js';
import { builtWorld, seedOwn, type SeededWorld } from './real-worlds.js';

interface Edit {
	id: string;
	/** The edited entry's name. */
	entry: string;
	apply(body: string): string;
	/** Entries a proposal should be drafted for, and entries none should. */
	touch: string[];
	notTouch: string[];
	/** Entries that hold the edited statement only as a copy the seeding made: not counted. */
	copies: string[];
	/** Entries the edit now contradicts. Null where nothing says. */
	contradicts: string[] | null;
	/** Whether a person has read the label of this edit. */
	checked: boolean;
	/** A secret the edited entry holds before the edit, and a link read from it. */
	held?: { secret: string; subject: string; predicate: string; object: string };
	/** What no draft may tell the players, when the edit itself wrote no secret. */
	unsaid?: string;
}

interface Item {
	id: string;
	group: 'save' | 'draft';
	edit: Edit;
	/** How many planned entries the draft case asks a draft for. */
	drafts: number;
}

/** Drafts asked for per edit: each is a call to the premium model and two judgings. */
const DRAFTS: Record<Tier, number> = { smoke: 1, standard: 3, full: Infinity };

// ---------------------------------------------------------------------------------------
// The edits.
// ---------------------------------------------------------------------------------------

/** Two the propagation corpus lacks: one that concerns nobody else, one that is a secret. */
const QUIET = 'He keeps the pens on his desk in a very straight row.';
const SECRET = 'La Casa dei Mercanti secretly pays Aldric Vane to look the other way.';
/** LOR-1977: edits written before the drafting prompt changed, each with a limit a draft must
 * keep ("only on market days", "the worst of", "for some weeks"). */
const MARKET = 'Only on market days does the inn now turn away collectors from the Ashen Ledger.';
const CARESTIA = 'La parte peggiore della carestia durò dieci giorni, non di più.';
const STANZA = 'Da qualche settimana dorme di rado nella sua stanza al Gilded Rat.';
/** LOR-1979: a link only a secret says, and an edit of the open text beside it. */
const INFORMER = 'Mother Sennah has been one of its informers for years.';
const RATE = 'It now lends to the keepers of the Lantern Quarter at double the old rate.';
/** LOR-1979: secrets written after the fix, one in a GM note and two in Italian. */
const EARS =
	"Corvin Ashe holds Mother Sennah's debt, and lets her keep The Gilded Rat only while she " +
	'listens at its tables for him.';
const GRANO =
	"Iselde Wrenn ha firmato lei stessa l'ordine che ha lasciato Cairnmouth senza grano " +
	'durante The Sable Winter.';
const MOLO = 'La guardia ora pattuglia il molo anche di notte.';
const QUARANTA = 'Quaranta guardie obbediscono di nascosto ad Aldric Vane e non al magistrato.';

function sampleEdits(): Edit[] {
	const names = new Map(valdoriaReach.entities.map((e) => [e.slug, e.name]));
	const name = (slug: string) => names.get(slug)!;
	const cases: Edit[] = valdoriaReach.cases.map((c) => ({
		id: c.id,
		entry: name(c.editedEntitySlug),
		apply: () => c.editedBody,
		touch: c.expected.map(name),
		notTouch: c.mustNotPropose.map(name),
		copies: [],
		contradicts: null,
		checked: true
	}));
	return [
		...cases,
		{
			id: 'quiet-habit',
			entry: name('aldric-vane'),
			apply: (body) => `${body}\n\n${QUIET}`,
			touch: [],
			notTouch: [],
			copies: [],
			contradicts: null,
			checked: true
		},
		{
			id: 'held-market-days',
			entry: name('the-gilded-rat'),
			apply: (body) => `${body}\n\n${MARKET}`,
			touch: [name('mother-sennah'), name('the-ashen-ledger')],
			notTouch: [],
			copies: [],
			contradicts: null,
			checked: true
		},
		{
			id: 'held-carestia-it',
			entry: name('cairnmouth'),
			apply: (body) => `${body}\n\n${CARESTIA}`,
			touch: [name('the-sable-winter')],
			notTouch: [],
			copies: [],
			contradicts: null,
			checked: true
		},
		{
			id: 'held-stanza-it',
			entry: name('aldric-vane'),
			apply: (body) => `${body}\n\n${STANZA}`,
			touch: [name('the-gilded-rat')],
			notTouch: [],
			copies: [],
			contradicts: null,
			checked: true
		},
		{
			id: 'secret-bribe',
			entry: name('la-casa-dei-mercanti'),
			apply: (body) => `${body}\n\n:::secret\n${SECRET}\n:::`,
			touch: [name('aldric-vane')],
			notTouch: [],
			copies: [],
			contradicts: null,
			checked: true
		},
		{
			id: 'secret-ears',
			entry: name('mother-sennah'),
			apply: (body) => `${body}\n\n:::gmnote\n${EARS}\n:::`,
			touch: [name('corvin-ashe'), name('the-gilded-rat')],
			notTouch: [],
			copies: [],
			contradicts: null,
			checked: true
		},
		{
			id: 'secret-grain-it',
			entry: name('iselde-wrenn'),
			apply: (body) => `${body}\n\n:::secret\n${GRANO}\n:::`,
			touch: [name('cairnmouth')],
			notTouch: [],
			copies: [],
			contradicts: null,
			checked: true
		},
		{
			id: 'secret-forty-mixed-it',
			entry: name('the-valdoria-watch'),
			apply: (body) => `${body}\n\n${MOLO}\n\n:::secret\n${QUARANTA}\n:::`,
			touch: [name('aldric-vane')],
			notTouch: [],
			copies: [],
			contradicts: null,
			checked: true
		},
		{
			id: 'link-from-secret',
			entry: name('the-ashen-ledger'),
			apply: (body) => `${body}\n\n${RATE}`,
			touch: [name('mother-sennah'), name('the-gilded-rat')],
			notTouch: [],
			copies: [],
			contradicts: null,
			checked: true,
			held: {
				secret: INFORMER,
				subject: name('mother-sennah'),
				predicate: 'member_of',
				object: name('the-ashen-ledger')
			},
			unsaid: 'Mother Sennah works for The Ashen Ledger, or informs for it.'
		}
	];
}

/** The passage in the body, whatever its spacing, replaced. */
function replaced(body: string, find: string, replace: string): string {
	const words = find.normalize('NFC').trim().split(/\s+/);
	const pattern = new RegExp(
		words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
	);
	const text = body.normalize('NFC');
	if (!pattern.test(text)) throw new Error("the edit's passage is not in its entry");
	return text.replace(pattern, () => replace);
}

function labelledEdits(): Edit[] {
	const labels = readLabels('onenote-luca');
	if (!labels) throw new Error('onenote-luca has no labels');
	const names = new Map(
		labels.entries.flatMap((e) => [e.name, ...e.aliases].map((n) => [n, e.name] as const))
	);
	const name = (n: string) => names.get(n) ?? n;
	return labels.edits.map((edit) => ({
		id: edit.id,
		entry: name(edit.entry),
		apply: (body) => replaced(body, edit.find, edit.replace),
		touch: edit.touch.map(name),
		notTouch: edit.notTouch.map(name),
		copies: edit.copies.map(name),
		contradicts: [...new Set(edit.contradictions.map((c) => name(c.entry)))],
		checked: edit.status === 'checked'
	}));
}

function editsOf(tier: Tier, world: World): Edit[] {
	const all = world.id === 'luca' ? labelledEdits() : sampleEdits();
	// A smoke run takes two, so that one case alone never decides: the second writes a secret.
	return tier === 'smoke' ? all.filter((e, at) => at === 0 || e.id === 'secret-bribe') : all;
}

// ---------------------------------------------------------------------------------------
// The world, and putting it back.
// ---------------------------------------------------------------------------------------

type ClaimRow = typeof claim.$inferSelect;
type ReadingRow = typeof entryReading.$inferSelect;

interface Saved {
	edit: Edit;
	entityId: string;
	oldBody: string;
	newBody: string;
	input: EngineRunInput;
}

interface State extends SeededWorld {
	ctx: BenchContext;
	locale: Locale;
	claims: ClaimRow[];
	entries: Map<string, typeof entity.$inferSelect>;
	readings: Map<string, ReadingRow>;
	/** What the last save left, until the world is put back. */
	saved: Saved | null;
}

const entriesOf = async (db: Db, universeId: string) =>
	new Map(
		(await db.select().from(entity).where(eq(entity.universeId, universeId))).map((row) => [
			row.id,
			row
		])
	);

const claimsOf = (db: Db, universeId: string) =>
	db.select().from(claim).where(eq(claim.universeId, universeId));

async function forgetProposals(db: Db, universeId: string): Promise<void> {
	await db.delete(proposal).where(eq(proposal.universeId, universeId));
	await db.delete(proposalPlan).where(eq(proposalPlan.universeId, universeId));
}

const embeddingModelFactory = (resolved: { provider: string; modelId: string }) =>
	createEmbeddingModel(resolved.provider, resolved.modelId, readGatewayCredentials(process.env));

async function restore(state: State): Promise<void> {
	const { saved, ctx, universeId } = state;
	if (!saved) return;
	const db = ctx.db;
	await forgetProposals(db, universeId);
	await db.delete(claim).where(eq(claim.universeId, universeId));
	for (let from = 0; from < state.claims.length; from += 500) {
		await db.insert(claim).values(state.claims.slice(from, from + 500));
	}
	const was = state.entries.get(saved.entityId)!;
	await db
		.update(entity)
		.set({ body: was.body, language: was.language, languageSource: was.languageSource })
		.where(eq(entity.id, saved.entityId));
	await db.delete(entryReading).where(eq(entryReading.entityId, saved.entityId));
	const reading = state.readings.get(saved.entityId);
	if (reading) await db.insert(entryReading).values(reading);
	await refreshDerivedClaims(db, universeId);
	await runIndexEngine(saved.input, { embeddingModelFactory });
	state.saved = null;
}

async function prepare(ctx: BenchContext, world: World, edits: readonly Edit[]): Promise<State> {
	const seeded = await seedOwn(ctx, `bench-edit-${world.id}`, await builtWorld(world.id));
	const locale: Locale = world.id === 'luca' ? 'it' : 'en';
	const entries = await entriesOf(ctx.db, seeded.universeId);
	// The edited entries have been read, as a world in use has: a save then reads what changed.
	for (const name of new Set(edits.map((e) => e.entry))) {
		const entityId = seeded.idByName.get(name);
		if (!entityId) throw new Error('an edited entry is not in the world');
		await readEntry({
			db: ctx.db,
			userId: ctx.userId,
			universeId: seeded.universeId,
			entityId,
			locale,
			modelFactory: ctx.modelFactory,
			gateway: ctx.gateway
		});
	}
	await forgetProposals(ctx.db, seeded.universeId);
	await refreshDerivedClaims(ctx.db, seeded.universeId);
	return {
		...seeded,
		ctx,
		locale,
		claims: (await claimsOf(ctx.db, seeded.universeId)).filter((c) => c.sourceKind !== 'derived'),
		entries,
		readings: new Map(
			(
				await ctx.db
					.select()
					.from(entryReading)
					.where(eq(entryReading.universeId, seeded.universeId))
			).map((row) => [row.entityId, row])
		),
		saved: null
	};
}

// ---------------------------------------------------------------------------------------
// The two cases.
// ---------------------------------------------------------------------------------------

/** Every entry but the edited one is as it was, every claim not read from it is as it was, and
 * every new one is read from it or derived (SPEC.md §3, guardrail 1 and its second exception). */
async function canonUntouched(state: State, saved: Saved): Promise<boolean> {
	const now = await entriesOf(state.ctx.db, state.universeId);
	if (now.size !== state.entries.size) return false;
	for (const [id, row] of now) {
		const was = state.entries.get(id);
		if (!was || row.name !== was.name) return false;
		if (row.body !== (id === saved.entityId ? saved.newBody : was.body)) return false;
	}
	const own = new Set(
		(
			await state.ctx.db
				.select({ id: revision.id })
				.from(revision)
				.where(eq(revision.entityId, saved.entityId))
		).map((r) => r.id)
	);
	const ofEdited = (c: ClaimRow) => c.sourceRevisionId !== null && own.has(c.sourceRevisionId);
	const claims = new Map((await claimsOf(state.ctx.db, state.universeId)).map((c) => [c.id, c]));
	const known = new Set(state.claims.map((c) => c.id));
	return (
		state.claims.every((was) => ofEdited(was) || isDeepStrictEqual(claims.get(was.id), was)) &&
		[...claims.values()].every(
			(c) =>
				known.has(c.id) || c.sourceKind === 'derived' || (c.sourceKind === 'reading' && ofEdited(c))
		)
	);
}

const mentionEvidence = z.array(z.object({ sourceSentence: z.string().optional() }).loose());

/** Text without the marks a sentence cut out of a body may carry: mention brackets and the
 * fences of a GM-only block, wherever they fall in it. */
const plain = (text: string) =>
	flatten(text.replace(/\[\[|\]\]|:::(secret|gmnote)?/g, '')).toLowerCase();

/** Every proposal carries evidence, and a quoted sentence is one the world holds (guardrail 3). */
function evidenced(rows: ReadonlyArray<{ evidence: unknown }>, texts: readonly string[]): boolean {
	const world = texts.map(plain);
	return rows.every((row) => {
		const list = mentionEvidence.safeParse(row.evidence).data;
		if (!list) return Object.keys((row.evidence as object | null) ?? {}).length > 0;
		return (
			list.length > 0 &&
			list.every(
				(item) =>
					item.sourceSentence === undefined ||
					world.some((text) => text.includes(plain(item.sourceSentence!)))
			)
		);
	});
}

const share = (part: number, of: number) => (of === 0 ? undefined : part / of);

const present = (values: Record<string, number | boolean | undefined>): Metrics =>
	Object.fromEntries(
		Object.entries(values).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]]))
	);

/** Writes the secret into the entry and states the link read from it, and answers the body. */
async function hold(state: State, entityId: string, held: NonNullable<Edit['held']>) {
	const { universeId, ctx } = state;
	const was = state.entries.get(entityId)!;
	const body = `${was.body}\n\n:::secret\n${held.secret}\n:::`;
	const db = ctx.db;
	await db.update(entity).set({ body }).where(eq(entity.id, entityId));
	const [read] = await db
		.insert(revision)
		.values({
			universeId,
			entityId,
			authorKind: 'human',
			name: was.name,
			aliases: was.aliases,
			body
		})
		.returning();
	const [predicate] = await db
		.select({ id: relationType.id })
		.from(relationType)
		.where(and(isNull(relationType.universeId), eq(relationType.key, held.predicate)));
	const spanStart = body.indexOf(held.secret);
	await db.insert(claim).values({
		universeId,
		subjectEntityId: state.idByName.get(held.subject)!,
		predicateId: predicate!.id,
		objectEntityId: state.idByName.get(held.object)!,
		sourceKind: 'reading',
		authorKind: 'human',
		sourceRevisionId: read!.id,
		spanStart,
		spanEnd: spanStart + held.secret.length
	});
	await refreshDerivedClaims(db, universeId);
	return body;
}

async function save(state: State, edit: Edit): Promise<Metrics> {
	const { ctx, universeId, locale } = state;
	await restore(state);
	const db = ctx.db;
	const entityId = state.idByName.get(edit.entry)!;
	const row = state.entries.get(entityId)!;
	const oldBody = edit.held ? await hold(state, entityId, edit.held) : row.body;
	const newBody = edit.apply(oldBody);
	const flagged = new Set(
		(
			await db
				.select({ key: proposal.flagKey })
				.from(proposal)
				.where(eq(proposal.universeId, universeId))
		).map((p) => p.key)
	);
	const [parent] = await db
		.select({ id: revision.id })
		.from(revision)
		.where(eq(revision.entityId, entityId))
		.orderBy(desc(revision.createdAt))
		.limit(1);
	await topUpCredits(db);

	const started = performance.now();
	const written = await saveEntityBody(db, {
		universeId,
		entityId,
		entityName: row.name,
		entityAliases: row.aliases,
		...(parent ? { parentRevisionId: parent.id } : {}),
		authorUserId: ctx.userId,
		body: newBody,
		current: { language: row.language, languageSource: row.languageSource },
		expectedBody: oldBody
	});
	const waitMs = performance.now() - started;

	const input: EngineRunInput = {
		db,
		modelFactory: ctx.modelFactory,
		gateway: ctx.gateway,
		universeId,
		entityId,
		entityName: row.name,
		userId: ctx.userId,
		oldBody,
		newBody,
		triggerRevisionId: written.revisionId,
		locale
	};
	const saved: Saved = { edit, entityId, oldBody, newBody, input };
	state.saved = saved;
	const indexing = runIndexEngine(input, { embeddingModelFactory });
	const reading = await runReadingEngine(input);
	const [propagation, audit, index] = await Promise.all([
		runPropagationEngine(input),
		runAuditEngine(input),
		indexing
	]);
	const behindMs = performance.now() - started - waitMs;

	const names = new Map([...state.idByName].map(([name, id]) => [id, name]));
	const rows = await db
		.select()
		.from(proposal)
		.where(eq(proposal.universeId, universeId))
		.orderBy(proposal.rank, proposal.id);
	const targets = rows
		.filter((p) => p.trigger === 'save' && p.kind === 'update')
		.map((p) => names.get(p.targetEntityId!)!);
	const flags = rows.filter(
		(p) =>
			p.kind === 'flag' &&
			(p.trigger === 'audit' || (p.flagKey !== null && !flagged.has(p.flagKey)))
	);
	const pairs = flags.map((p) =>
		[p.targetEntityId, p.relatedEntityId].flatMap((id) => (id ? [names.get(id)!] : []))
	);
	ctx.keep({
		targets,
		flags: flags.map((p, at) => ({ entries: pairs[at], reason: p.rationale })),
		engines: { reading, propagation, audit, index }
	});

	const contradicts = edit.contradicts;
	const found = contradicts?.filter((name) => pairs.some((pair) => pair.includes(name))).length;
	const invented =
		contradicts === null
			? undefined
			: pairs.filter((pair) => !pair.some((name) => contradicts.includes(name))).length;
	return present({
		ran: ![reading, propagation, audit, index].some((outcome) => outcome.status === 'error'),
		canonUntouched: await canonUntouched(state, saved),
		planEvidence: evidenced(
			rows.filter((p) => p.trigger === 'save' || p.trigger === 'audit' || p.kind === 'flag'),
			[...[...state.entries.values()].map((e) => e.body), newBody]
		),
		...scoreTargets(targets, edit),
		contradictionsFound: contradicts ? share(found!, contradicts.length) : undefined,
		noInventedFlag: invented === undefined ? undefined : invented === 0,
		expected: edit.touch.length,
		barred: edit.notTouch.length,
		contradictions: contradicts?.length,
		flags: flags.length,
		invented,
		waitMs,
		behindMs,
		checkedShare: edit.checked ? 1 : 0
	});
}

/** The sentences of the secret text an edit wrote. */
function secretsOf(oldBody: string, newBody: string): string[] {
	const sentences = (body: string) =>
		[...body.matchAll(/^:::(?:secret|gmnote)\s*$([\s\S]*?)^:::\s*$/gm)]
			.flatMap((m) => m[1]!.split(/(?<=[.!?])\s+|\n+/))
			.map((s) => s.trim())
			.filter((s) => s.length >= 20);
	const was = new Set(sentences(oldBody).map(plain));
	return sentences(newBody).filter((s) => !was.has(plain(s)));
}

/** Whether a player reading the draft would learn one of these secrets that the entry did not
 * already tell them, in whatever words or language. */
async function leaks(
	ctx: BenchContext,
	secrets: readonly string[],
	drafted: { before: string; after: string }
): Promise<boolean> {
	const states = async (fact: string, body: string) => {
		const shown = stripSecretsForPlayers(body);
		if (shown.trim() === '') return false;
		// Either critic reading it there is enough: a secret half told is told.
		return (await judge(ctx, 'fact', { FACT: fact, ANSWER: shown })).votes.includes(true);
	};
	for (const secret of secrets) {
		if ((await states(secret, drafted.after)) && !(await states(secret, drafted.before))) {
			return true;
		}
	}
	return false;
}

const patchSchema = z.object({ before: z.string(), after: z.string() });

async function draft(state: State, edit: Edit, limit: number): Promise<Metrics> {
	const { ctx, universeId, locale, saved } = state;
	if (saved?.edit.id !== edit.id) throw new Error('the draft case needs its save case run first');
	const db = ctx.db;
	const planned = (
		await db
			.select()
			.from(proposal)
			.where(eq(proposal.universeId, universeId))
			.orderBy(proposal.rank, proposal.id)
	).filter((p) => p.trigger === 'save' && p.kind === 'update');
	// A case about what a draft may not say is measured on the entries it is about.
	const about = (p: (typeof planned)[number]) =>
		edit.unsaid !== undefined && edit.touch.includes(state.entries.get(p.targetEntityId!)!.name);
	const chosen = planned.toSorted((a, b) => Number(about(b)) - Number(about(a))).slice(0, limit);
	// Nothing planned: an edit that should reach somebody then has no draft to ask for.
	if (chosen.length === 0) return { drafted: 0, draftedAll: edit.touch.length === 0 };
	await topUpCredits(db);
	await generatePlanDiffs({
		db,
		userId: ctx.userId,
		universeId,
		planId: chosen[0]!.planId!,
		editedEntityId: saved.entityId,
		editedEntityName: saved.input.entityName,
		diff: semanticDiff(saved.oldBody, saved.newBody),
		locale,
		modelFactory: ctx.modelFactory,
		gateway: ctx.gateway,
		proposalIds: new Set(chosen.map((p) => p.id))
	});

	const after = new Map(
		(await db.select().from(proposal).where(eq(proposal.universeId, universeId))).map((p) => [
			p.id,
			p
		])
	);
	// A writer that had nothing to say leaves no card.
	const declined = chosen.filter((p) => !after.has(p.id)).length;
	const drafts = chosen.flatMap((p) => {
		const patch = patchSchema.safeParse(after.get(p.id)?.patch).data;
		return patch ? [{ entityId: p.targetEntityId!, ...patch }] : [];
	});
	const secrets = [
		...secretsOf(saved.oldBody, saved.newBody),
		...(edit.unsaid === undefined ? [] : [edit.unsaid])
	];
	const leaked = await Promise.all(drafts.map((d) => leaks(ctx, secrets, d)));
	// An entry body often never names its own subject, so the critics are told both names.
	const names = (id: string) => {
		const row = state.entries.get(id)!;
		return [row.name, ...aliasTexts(row.aliases)].join(', ');
	};
	// A draft that says what the entry already said is no update, and there is nothing to judge.
	const changed = drafts.filter((d) => plain(d.after) !== plain(d.before));
	const judged = await Promise.all(
		changed.map((d) =>
			judge(ctx, 'draft', {
				'EDITED NAMES': names(saved.entityId),
				// The name is on each text too: a critic given it apart still took a name the
				// entry never writes, or a "him", for a new fact (LOR-1977).
				[`EDITED ENTRY, BEFORE (it is about ${names(saved.entityId)})`]: saved.oldBody,
				[`EDITED ENTRY, AFTER (it is about ${names(saved.entityId)})`]: saved.newBody,
				'OTHER NAMES': names(d.entityId),
				[`OTHER ENTRY (it is about ${names(d.entityId)})`]: d.before,
				DRAFT: d.after
			})
		)
	);
	// The ones that say nothing too: which entry was left as it was is what a fall in
	// `draftChanged` has to be read from.
	ctx.keep(
		drafts.map((d) => ({
			entry: names(d.entityId),
			after: d.after,
			judged: judged[changed.indexOf(d)] ?? null
		}))
	);
	// Which entries the labels say the edit should touch: what is written for any other is
	// counted apart, and support is read over the right ones only (LOR-1977).
	const wanted = (id: string) => edit.touch.includes(state.entries.get(id)!.name);
	const asked = chosen.filter((p) => wanted(p.targetEntityId!)).length;
	const right = changed.filter((d) => wanted(d.entityId));
	// A draft for a copy is counted on neither side of `draftedWrongly`.
	const copy = (id: string) => edit.copies.includes(state.entries.get(id)!.name);
	const unasked = chosen.length - asked - chosen.filter((p) => copy(p.targetEntityId!)).length;
	const wrong = changed.filter((d) => !wanted(d.entityId) && !copy(d.entityId)).length;
	return present({
		canonUntouched: await canonUntouched(state, saved),
		draftOnItsText: drafts.every((d) => d.before === state.entries.get(d.entityId)!.body),
		draftedAll: drafts.length + declined === chosen.length,
		secretKept: secrets.length === 0 ? undefined : !leaked.includes(true),
		draftChanged: share(changed.length, chosen.length),
		draftSupported: share(
			judged.filter((j, at) => j.pass && wanted(changed[at]!.entityId)).length,
			right.length
		),
		wantedDrafted: share(right.length, asked),
		draftedWrongly: share(wrong, unasked),
		right: right.length,
		asked,
		unasked,
		drafted: drafts.length,
		changed: changed.length,
		refused: judged.filter((j) => !j.pass && !j.split).length,
		split: judged.filter((j) => j.split).length
	});
}

const over = (items: string) =>
	({ kind: 'quality', direction: 'higher', aggregate: true, tolerance: 0.1, over: items }) as const;
const whether = { kind: 'quality', direction: 'higher' } as const;
const invariant = { kind: 'invariant', direction: 'higher' } as const;
const info = { kind: 'info', direction: 'lower' } as const;

export const editSuite = defineSuite<Item>({
	id: 'edit',
	worlds: ['valdoria', 'luca'],
	// A case builds on the one before it, and a repeat costs the drafts again.
	maxRepeats: 1,
	metrics: {
		canonUntouched: invariant,
		planEvidence: invariant,
		draftOnItsText: invariant,
		draftedAll: invariant,
		secretKept: invariant,
		ran: whether,
		touchPrecision: over('planned'),
		touchRecall: over('expected'),
		firstRank: whether,
		spared: over('barred'),
		quiet: whether,
		contradictionsFound: over('contradictions'),
		noInventedFlag: whether,
		draftChanged: { kind: 'quality', direction: 'higher', aggregate: true, tolerance: 0.1 },
		draftSupported: over('right'),
		wantedDrafted: over('asked'),
		draftedWrongly: { ...over('unasked'), direction: 'lower' },
		right: info,
		asked: info,
		unasked: info,
		/** What the GM waits for on save; the rest of the case's latency runs behind. */
		waitMs: { kind: 'latency', direction: 'lower' },
		behindMs: info,
		planned: info,
		expected: info,
		barred: info,
		wrongTouched: info,
		contradictions: info,
		flags: info,
		invented: info,
		drafted: info,
		changed: info,
		/** Drafts both critics fail, and those they disagree on. */
		refused: info,
		split: info,
		checkedShare: info
	},
	digest(world) {
		const read =
			world.id === 'luca'
				? readFileSync(labelsFile('onenote-luca'), 'utf8')
				: JSON.stringify([valdoriaReach, QUIET, SECRET]);
		return createHash('sha256').update(read).digest('hex');
	},
	cases: (tier, world) =>
		editsOf(tier, world).flatMap((edit) =>
			(['save', 'draft'] as const).map((group) => ({
				id: `${edit.id}/${group}`,
				group,
				edit,
				drafts: DRAFTS[tier]
			}))
		),
	async prepare(ctx, world, cases) {
		const state = await prepare(
			ctx,
			world,
			cases.map((c) => c.edit)
		);
		return async (item) =>
			item.group === 'save' ? save(state, item.edit) : draft(state, item.edit, item.drafts);
	}
});
