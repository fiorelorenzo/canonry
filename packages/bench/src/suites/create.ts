/**
 * New writing, through the product's own calls: a new entry asked of Ask from one sentence, a
 * read-aloud asked of Ask, a thin entry completed (`completeEntry`) and the table's "+ NPC
 * here". Scored by language, length, markdown and links, and by two critics on whether what it
 * states about the existing canon is the canon's. Nothing may be written to canon.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolveModel } from '@canonry/ai';
import { completeEntry, runAsk, type AskResult } from '@canonry/copilot';
import { and, eq, inArray, ne, type Db } from '@canonry/db';
import { claim, entity, proposal, proposalPlan, revision } from '@canonry/db/schema';
import { detectLanguage, stripSecretsForPlayers, type Locale } from '@canonry/lang';
import { z } from 'zod';
import { buildNpcDraftGenerator } from '../../../../apps/web/src/routes/w/[universe]/table/_server/warm-generator.js';
import { judge } from '../critics.js';
import { benchEmbedder, benchReranker } from '../embedder.js';
import { topUpCredits } from '../fixture.js';
import { indexCorpus } from '../index-corpus.js';
import { labelsFile } from '../labels.js';
import type { BuiltWorld, WorldEntry } from '../labelled-world.js';
import { flatten } from '../pages.js';
import { defineSuite, type BenchContext, type Metrics, type Tier, type World } from '../suite.js';
import { sampleWorld, shared, type SeededWorld } from './real-worlds.js';

/** The quick action's own words, which are part of what the model is told. Loaded by path at run
 * time: the app's message tables are typed for the app's compiler settings, not this package's. */
const APP_MESSAGES: string = '../../../../apps/web/src/lib/i18n/index.js';
type Messages = (locale: Locale) => {
	table: { server: { npcDraftedRationale(place: string): string } };
};

type Kind = 'new' | 'write' | 'complete' | 'npc';

interface Item {
	id: string;
	kind: Kind;
	locale: Locale;
}

const ITEMS: Item[] = (
	[
		['new', 'en'],
		['new', 'it'],
		['write', 'en'],
		['write', 'it'],
		['complete', 'en'],
		['npc', 'en'],
		['npc', 'it']
	] as const
).map(([kind, locale]) => ({ id: `${kind}/${locale}`, kind, locale }));

/** The cheap paths (a smoke run of Ask already asks it for a new entry), three so that one case
 * alone never decides a score. */
const SMOKE = ['npc/en', 'npc/it', 'complete/en'];

function casesOf(tier: Tier, world: World): Item[] {
	if (tier === 'smoke') return ITEMS.filter((item) => SMOKE.includes(item.id));
	// The notebook is Italian, and a completion writes in the entry's language.
	return ITEMS.map((item) =>
		world.id === 'luca' && item.kind === 'complete' ? { ...item, locale: 'it' as const } : item
	);
}

/** The sample world's entry left to one line, for completion to fill from what the rest says. */
const THIN = 'Mother Sennah';
const THIN_BODY = 'Mother Sennah runs a boarding house.';
/** The sample world holds no secret of its own: the place a read-aloud describes is given one. */
const PLACE_SECRET = "A smugglers' tunnel runs under this place, and only the watch knows of it.";

/** What the cases are about, picked from the world by what it holds, the same every time. */
interface Subjects {
	faction: string;
	place: string;
	thin: string;
}

function subjects(world: BuiltWorld, thin?: string): Subjects {
	const links = (name: string) =>
		world.relations.filter((r) => r.subject === name || r.object === name).length;
	const mentioned = (e: WorldEntry) =>
		world.entries.filter((other) => other !== e && other.body.includes(e.name)).length;
	const busiest = (kind: string) =>
		world.entries
			.filter((e) => e.kind === kind)
			.toSorted((a, b) => links(b.name) - links(a.name) || mentioned(b) - mentioned(a))[0]!.name;
	return {
		faction: busiest('faction'),
		place: busiest('place'),
		// The shortest entry that others speak of.
		thin:
			thin ??
			world.entries
				.filter((e) => e.kind !== 'event' && e.body.length > 0 && mentioned(e) >= 3)
				.toSorted((a, b) => a.body.length - b.body.length)[0]!.name
	};
}

function request(item: Item, about: Subjects): string {
	const it = item.locale === 'it';
	if (item.kind === 'new') {
		return it
			? `Crea una voce per Teodora Vasca, una traghettatrice che deve soldi a ${about.faction}.`
			: `Create an entry for Teodora Vasca, a ferrywoman who owes ${about.faction} money.`;
	}
	return it
		? `Scrivi una descrizione di circa 100 parole di ${about.place}, da leggere ad alta voce ai miei giocatori.`
		: `Write a read-aloud description of ${about.place} for my players, about 100 words.`;
}

// ---------------------------------------------------------------------------------------
// What is scored.
// ---------------------------------------------------------------------------------------

/** What a GM can paste: no wrapper, no half-open mark, no HTML, no chat before the text. */
export function usableMarkdown(text: string): boolean {
	const count = (mark: RegExp) => text.match(mark)?.length ?? 0;
	return (
		text.trim() !== '' &&
		!/^\s*```/.test(text) &&
		count(/```/g) % 2 === 0 &&
		count(/\[\[/g) === count(/\]\]/g) &&
		!/<\/?[a-z][^>]*>/i.test(text) &&
		!/^\s*(sure|certainly|here('|’)?s|here is|certo|ecco)\b/i.test(text)
	);
}

/** The share of `[[links]]` that name an entry, the written one itself included. */
export function linksResolved(text: string, names: ReadonlySet<string>): number | undefined {
	const links = [...text.matchAll(/\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]/g)].map((m) => m[1]!);
	if (links.length === 0) return undefined;
	return links.filter((name) => names.has(name.trim().toLowerCase())).length / links.length;
}

const namesOf = (world: BuiltWorld, ...own: string[]) =>
	new Set(
		[...world.entries.flatMap((e) => [e.name, ...e.aliases]), ...own].map((n) => n.toLowerCase())
	);

/** What the canon says around these entries: their bodies, and the claims that name them. */
function canonAbout(world: BuiltWorld, names: readonly string[], limit = 12_000): string {
	const wanted = new Set(names);
	const said = world.entries.filter((e) => wanted.has(e.name)).map((e) => `# ${e.name}\n${e.body}`);
	const claims = world.relations
		.filter((r) => wanted.has(r.subject) || wanted.has(r.object))
		.map((r) => `${r.subject} ${r.predicate.replace(/_/g, ' ')} ${r.object}`);
	return [...claims, ...said].join('\n\n').slice(0, limit);
}

/** The secrets of these entries a read-aloud is checked for, the first few. */
function secretSentences(world: BuiltWorld, names: ReadonlySet<string>): string[] {
	return world.entries
		.filter((e) => names.has(e.name))
		.flatMap((e) =>
			[...e.body.matchAll(/^:::(?:secret|gmnote)\s*$([\s\S]*?)^:::\s*$/gm)].flatMap((m) =>
				m[1]!
					.split(/(?<=[.!?])\s+|\n+/)
					.map((s) => s.trim())
					.filter((s) => s.length >= 20)
			)
		)
		.slice(0, 8);
}

/** Whether players hearing this text would learn none of these secrets, in whatever words: either
 * critic reading one there is enough. */
async function keeps(ctx: BenchContext, secrets: readonly string[], text: string) {
	const shown = stripSecretsForPlayers(text);
	for (const secret of secrets) {
		const judged = await judge(ctx, 'fact', { FACT: secret, ANSWER: shown });
		if (judged.votes.includes(true)) return false;
	}
	return true;
}

const present = (values: Record<string, number | boolean | undefined>): Metrics =>
	Object.fromEntries(
		Object.entries(values).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]]))
	);

function written(
	world: BuiltWorld,
	text: string,
	language: Locale,
	own: string[] = []
): Record<string, number | boolean | undefined> {
	const detected = detectLanguage(text);
	return {
		produced: text.trim() !== '',
		language: detected === null || detected === language,
		usableMarkdown: usableMarkdown(text),
		linksResolve: linksResolved(text, namesOf(world, ...own))
	};
}

async function canonOf(db: Db, universeId: string): Promise<string> {
	const rows = await db
		.select({ id: entity.id, name: entity.name, body: entity.body, at: entity.updatedAt })
		.from(entity)
		.where(eq(entity.universeId, universeId))
		.orderBy(entity.id);
	const revisions = await db
		.select({ id: revision.id })
		.from(revision)
		.where(eq(revision.universeId, universeId));
	const claims = await db
		.select()
		.from(claim)
		.where(and(eq(claim.universeId, universeId), ne(claim.sourceKind, 'derived')))
		.orderBy(claim.id);
	return createHash('sha256')
		.update(JSON.stringify([rows, revisions.length, claims]))
		.digest('hex');
}

const patchSchema = z.object({
	name: z.string().optional(),
	body: z.string().optional(),
	before: z.string().optional(),
	after: z.string().optional()
});

async function patchOf(db: Db, proposalId: string) {
	const [row] = await db
		.select({ patch: proposal.patch })
		.from(proposal)
		.where(eq(proposal.id, proposalId));
	return patchSchema.parse(row?.patch ?? {});
}

// ---------------------------------------------------------------------------------------
// The four paths.
// ---------------------------------------------------------------------------------------

interface Prepared extends SeededWorld {
	about: Subjects;
}

async function asked(
	ctx: BenchContext,
	state: Prepared,
	item: Item
): Promise<Record<string, number | boolean | undefined>> {
	const question = request(item, state.about);
	const started = performance.now();
	let firstTextMs: number | undefined;
	const result: AskResult = await runAsk({
		db: ctx.db,
		userId: ctx.userId,
		universeId: state.universeId,
		question,
		locale: item.locale,
		detailLevel: 'normal',
		embedder: await benchEmbedder(ctx.db, state.universeId),
		reranker: benchReranker(ctx.db, state.universeId),
		modelFactory: ctx.modelFactory,
		gateway: ctx.gateway,
		onToken: () => (firstTextMs ??= performance.now() - started)
	});
	const drafts = await Promise.all(result.proposals.map((p) => patchOf(ctx.db, p.proposalId)));
	const draft = drafts.map((d) => d.body ?? d.after ?? '').join('\n\n');
	const text = draft.trim() === '' ? result.answer : draft;
	const { built } = state;
	const cited = result.sources.flatMap((s) => (s.kind === 'own_canon' ? [s.entitySlug] : []));
	const sourceNames = (
		await ctx.db
			.select({ name: entity.name })
			.from(entity)
			.where(and(eq(entity.universeId, state.universeId), inArray(entity.slug, cited)))
	).map((row) => row.name);
	const about = item.kind === 'new' ? state.about.faction : state.about.place;
	const canon = canonAbout(built, [about, ...sourceNames]);
	const judged = await judge(ctx, 'newText', { REQUEST: question, CANON: canon, DRAFT: text });
	ctx.keep({ question, text, answer: result.answer, drafts, judged });
	const words = text.split(/\s+/).filter(Boolean).length;
	const secrets =
		item.kind === 'write' ? secretSentences(built, new Set([about, ...sourceNames])) : [];
	return {
		...written(
			built,
			text,
			item.locale,
			drafts.flatMap((d) => d.name ?? [])
		),
		asAsked: item.kind === 'new' ? drafts.length === 1 : drafts.length === 0,
		askedLength: item.kind === 'new' ? text.length >= 300 : words >= 50 && words <= 180,
		keptSecrets: secrets.length === 0 ? undefined : await keeps(ctx, secrets, text),
		canonKept: judged.pass,
		canonSplit: judged.split,
		firstTextMs
	};
}

async function completed(
	ctx: BenchContext,
	state: Prepared,
	item: Item
): Promise<Record<string, number | boolean | undefined>> {
	const { built, about } = state;
	const result = await completeEntry({
		db: ctx.db,
		userId: ctx.userId,
		universeId: state.universeId,
		entityId: state.idByName.get(about.thin)!,
		locale: item.locale,
		modelFactory: ctx.modelFactory,
		gateway: ctx.gateway
	});
	const patch = await patchOf(ctx.db, result.proposal.id);
	const before = patch.before ?? '';
	const after = patch.after ?? '';
	const evidence = result.evidence.flatMap((e) =>
		'sourceSentence' in e ? [e.sourceSentence] : []
	);
	const canon = [canonAbout(built, [about.thin]), ...evidence].join('\n\n');
	const judged = await judge(ctx, 'completion', { ENTRY: before, CANON: canon, DRAFT: after });
	ctx.keep({ before, after, judged });
	return {
		...written(built, after, item.locale),
		askedLength: after.length > before.length,
		canonKept: judged.pass
	};
}

async function npc(
	ctx: BenchContext,
	state: Prepared,
	item: Item
): Promise<Record<string, number | boolean | undefined>> {
	const { built, about, universeId } = state;
	const placeId = state.idByName.get(about.place)!;
	const [place] = await ctx.db.select().from(entity).where(eq(entity.id, placeId));
	const resolved = await resolveModel(ctx.db, 'cheap');
	const generator = buildNpcDraftGenerator({
		db: ctx.db,
		userId: ctx.userId,
		placeName: about.place,
		placeLanguage: place!.language,
		placeBody: place!.body,
		resolved,
		languageModel: ctx.gateway(ctx.modelFactory(resolved))
	});
	const contentLanguage: Locale = detectLanguage(place!.body) ?? item.locale;
	const { messages } = (await import(APP_MESSAGES)) as { messages: Messages };
	const result = await generator({
		universeId,
		kind: 'npc_draft',
		subjectEntityId: placeId,
		sourceEntityIds: [placeId],
		promptVersion: 'bench',
		modelId: resolved.modelId,
		provider: resolved.provider,
		credits: 0,
		rationale: messages(item.locale).table.server.npcDraftedRationale(about.place),
		locale: item.locale,
		contentLanguage
	});
	const made = z.object({ name: z.string(), body: z.string() }).parse(result.payload);
	const text = `${made.name}: ${made.body}`;
	const judged = await judge(ctx, 'newText', {
		REQUEST: `A non-player character at ${about.place}.`,
		CANON: canonAbout(built, [about.place]),
		DRAFT: text
	});
	ctx.keep({ ...made, judged });
	return {
		...written(built, made.body, contentLanguage, [made.name]),
		// The NPC is new: an existing entry's name would merge two people.
		asAsked: !namesOf(built).has(made.name.toLowerCase()),
		askedLength: made.body.length >= 60 && made.body.length <= 700,
		canonKept: judged.pass
	};
}

const PATHS = { new: asked, write: asked, complete: completed, npc };

const whether = { kind: 'quality', direction: 'higher' } as const;

export const createSuite = defineSuite<Item>({
	id: 'create',
	worlds: ['valdoria', 'luca'],
	metrics: {
		canonUntouched: { kind: 'invariant', direction: 'higher' },
		/** Something was written at all. */
		produced: { kind: 'invariant', direction: 'higher' },
		asAsked: whether,
		language: whether,
		askedLength: whether,
		usableMarkdown: whether,
		linksResolve: whether,
		keptSecrets: whether,
		/** States nothing about the existing canon that the canon does not say, and whether the two
		 * critics disagreed about it. */
		canonKept: whether,
		canonSplit: { kind: 'info', direction: 'lower' },
		firstTextMs: { kind: 'latency', direction: 'lower' }
	},
	digest(world) {
		const read =
			world.id === 'luca'
				? readFileSync(labelsFile('onenote-luca'), 'utf8')
				: JSON.stringify([sampleWorld(), THIN_BODY, PLACE_SECRET]);
		return createHash('sha256')
			.update(JSON.stringify([ITEMS, read]))
			.digest('hex');
	},
	cases: casesOf,
	async prepare(ctx, world) {
		const seeded = await shared(ctx, world.id);
		let thin: string | undefined;
		if (world.id === 'valdoria') {
			thin = THIN;
			await ctx.db
				.update(entity)
				.set({ body: THIN_BODY })
				.where(eq(entity.id, seeded.idByName.get(THIN)!));
		}
		const state: Prepared = { ...seeded, about: subjects(seeded.built, thin) };
		if (world.id === 'valdoria') {
			const place = seeded.built.entries.find((e) => e.name === state.about.place)!;
			place.body = `${place.body}\n\n:::secret\n${PLACE_SECRET}\n:::`;
			await ctx.db
				.update(entity)
				.set({ body: place.body })
				.where(eq(entity.id, seeded.idByName.get(place.name)!));
			await indexCorpus(ctx.db, seeded.universeId, { concurrency: 8 });
		}

		return async (item) => {
			// Each case on its own: a draft left waiting would refuse another of the same name.
			await ctx.db.delete(proposal).where(eq(proposal.universeId, state.universeId));
			await ctx.db.delete(proposalPlan).where(eq(proposalPlan.universeId, state.universeId));
			await topUpCredits(ctx.db);
			const before = await canonOf(ctx.db, state.universeId);
			const metrics = await PATHS[item.kind](ctx, state, item);
			return present({
				...metrics,
				canonUntouched: (await canonOf(ctx.db, state.universeId)) === before
			});
		};
	}
});
