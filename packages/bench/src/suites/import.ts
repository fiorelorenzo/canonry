/**
 * The import, the product's `ImportJobRunner` with the real driver, on real exports. One group
 * per export (a format, at a scope), imported into a universe of its own:
 *
 * - `<group>/import-NN`: a few documents of the job, so the budget stops between them. Nothing
 *   may be written to canon, and every proposal's evidence has to be in its document.
 * - `<group>/score`: every proposal accepted, as a GM who takes all of it would, and the canon
 *   scored against the labels; no two entries may share a name.
 * - `<group>/again`: the same export a second time.
 * - `obsidian-hidden`: a few notes of the sample world's vault, each with a GM note added. What
 *   the notes say has to stay in secrets, and the rest has to arrive open.
 * - `<group>/changed`: the sample world's export a month later (Obsidian only).
 * - `<scope>/agreement`: what the formats of one notebook at one scope found in common. It needs
 *   no labels.
 *
 * Documents are enumerated as an upload enumerates them (`documentsForPlaybook`), so a format
 * the product cannot open scores as unreadable rather than being worked around.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveModel, toEur } from '@canonry/ai';
import {
	and,
	eq,
	isRelationTypeProposalKind,
	ne,
	rejectProposal,
	undoAcceptedProposal,
	type Db
} from '@canonry/db';
import {
	claim,
	entity,
	entityKind,
	entitySourceRef,
	importJob,
	modelCall,
	proposal,
	proposalPlan,
	relationType,
	revision,
	userBilling
} from '@canonry/db/schema';
import {
	acceptAnyImportProposal,
	admitAndCreateImportJob,
	ArchiveSourceReader,
	createLoopLogger,
	DbModelSelector,
	deriveJobBudget,
	documentsForPlaybook,
	estimateAveragesForPlaybook,
	GatewayDriver,
	ImportJobRunner,
	InMemoryImageStore,
	loadBuiltinPlaybook,
	sourceKey,
	type JobDocument,
	type RunImportJobResult
} from '@canonry/import';
import { aliasTexts, entriesNamed, nameKey, stripSecretsForPlayers } from '@canonry/lang';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { z } from 'zod';
import { extractCorpus } from '../corpora.js';
import {
	archivePath,
	buildCorpus,
	manifestPath,
	RENDERERS,
	type CorpusManifest
} from '../corpus/build.js';
import { relationKey, type DocumentExpectation } from '../corpus/types.js';
import { worldV1, worldV2 } from '../corpus/valdoria-reach.js';
import { topUpCredits } from '../fixture.js';
import { judge } from '../critics.js';
import { benchMatching } from '../import-matching.js';
import {
	agreement,
	duplicates,
	goldFromLabels,
	scoreEntries,
	scoreRelations,
	withoutRules,
	type FoundEntry,
	type GoldEntry,
	type FoundRelation,
	type Gold
} from '../import-score.js';
import { labelsFile, readLabels, readRulesPages } from '../labels.js';
import { corpusPages, oneNotePages, titleKey, walkFiles } from '../pages.js';
import { defineSuite, type BenchContext, type Metrics, type Tier, type World } from '../suite.js';
import { freshUniverse } from './seeding.js';

/** Documents a case imports. */
const CHUNK = 5;
/** Documents of each public world, per tier. */
const DOCUMENTS: Record<Tier, number> = { smoke: 3, standard: 10, full: Infinity };
/** Pages of a section a standard run imports. */
const SECTION_SAMPLE = 8;
const SMOKE_FORMATS = ['obsidian'];
/** Notes of the vault that get a GM note. */
const HIDDEN_NOTES = 8;
/** The sample world's formats whose export a month later is imported too. */
const CHANGED = ['obsidian', 'onenote', 'kanka'];
/** The playbooks each public world is imported with. Kanka with its own and with what an upload
 * of it is detected as. */
const PLAYBOOKS: Record<string, string[]> = {
	valdris: ['obsidian'],
	atlante: ['generic'],
	bassa: ['pdf'],
	tavern: ['pdf'],
	kanka: ['kanka', 'generic']
};

interface Export {
	group: string;
	playbook: string;
	reader: ArchiveSourceReader;
	documents: JobDocument[];
	/** How many pages of the labels these documents hold. */
	pages: number;
	gold: Gold | null;
	/** Exports of one scope are of the same content and should find the same entries. */
	scope?: string;
	/** A word only the GM note of one document says, one per document. */
	hidden?: string[];
}

type Item = { id: string; group: string } & (
	| { kind: 'import'; export: Export; documents: JobDocument[] }
	| { kind: 'score' | 'again' | 'death' | 'changed'; export: Export }
	| { kind: 'agreement'; scope: string; groups: string[] }
);

/** `count` of them, spread over the whole list, the same ones every time. */
function spread<T>(all: T[], count: number): T[] {
	if (all.length <= count) return all;
	return Array.from({ length: count }, (_, at) => all[Math.floor((at * all.length) / count)]!);
}

const withoutExtension = (name: string) => name.replace(/\.[^./]+$/, '');

// ---------------------------------------------------------------------------------------
// The exports of each world.
// ---------------------------------------------------------------------------------------

function sampleGold(expectations: DocumentExpectation[]): Gold {
	const entries = new Set(expectations.flatMap((d) => d.expectEntities));
	const relations = new Set(expectations.flatMap((d) => d.expectRelations));
	const known = new Set(worldV1.entities.map((e) => e.slug));
	return {
		checkedShare: 1,
		entries: [
			...worldV1.entities.map((e) => ({
				name: e.name,
				aliases: e.aliases,
				kinds: [e.type],
				need: entries.has(e.slug) ? ('must' as const) : ('may' as const)
			})),
			...expectations
				.flatMap((d) => d.mustNotPropose ?? [])
				.filter((slug) => !known.has(slug))
				.map((slug) => ({
					name: slug.replace(/-/g, ' '),
					aliases: [],
					kinds: [],
					need: 'must_not' as const
				}))
		],
		relations: worldV1.relations.map((r) => {
			const name = (slug: string) => worldV1.entities.find((e) => e.slug === slug)!.name;
			return {
				subject: name(r.from),
				predicate: r.label.replace(/ /g, '_'),
				object: name(r.to),
				literal: false,
				need: relations.has(relationKey(r)) ? ('must' as const) : ('may' as const)
			};
		})
	};
}

async function sampleExports(tier: Tier): Promise<Export[]> {
	const formats = tier === 'smoke' ? SMOKE_FORMATS : Object.keys(RENDERERS);
	await buildCorpus(formats);
	const exports = await Promise.all(
		formats.map(async (format): Promise<Export> => {
			const manifest = z
				.object({ playbook: z.string(), documents: z.array(z.custom<DocumentExpectation>()) })
				.parse(JSON.parse(readFileSync(manifestPath(format, 'v1'), 'utf8')));
			const reader = ArchiveSourceReader.open(readFileSync(archivePath(format, 'v1')));
			const all = await documentsForPlaybook(manifest.playbook, reader);
			const documents = tier === 'smoke' ? all.slice(0, DOCUMENTS.smoke) : all;
			const paths = new Set(documents.map((d) => d.sourcePath));
			return {
				group: format,
				playbook: manifest.playbook,
				reader,
				documents,
				pages: documents.length,
				gold: sampleGold(manifest.documents.filter((d) => paths.has(d.sourcePath)))
			};
		})
	);
	return tier === 'smoke' ? exports : [...exports, await hiddenExport()];
}

/** The vault with a GM note at the foot of its first notes, each saying a word nothing else
 * does. */
async function hiddenExport(): Promise<Export> {
	const files = unzipSync(readFileSync(archivePath('obsidian', 'v1')));
	const all = await documentsForPlaybook('obsidian', ArchiveSourceReader.open(zipSync(files)));
	const documents = all.slice(0, HIDDEN_NOTES);
	const hidden = documents.map((_, at) => `Quorlyn${at + 1}`);
	for (const [at, { sourcePath }] of documents.entries()) {
		const name = withoutExtension(path.basename(sourcePath));
		const note = `Only the GM knows that ${name} answers to the watchword ${hidden[at]}.`;
		files[sourcePath] = strToU8(`${strFromU8(files[sourcePath]!)}\n\n:::gmnote\n${note}\n:::\n`);
	}
	const manifest = z
		.object({ documents: z.array(z.custom<DocumentExpectation>()) })
		.parse(JSON.parse(readFileSync(manifestPath('obsidian', 'v1'), 'utf8')));
	const paths = new Set(documents.map((d) => d.sourcePath));
	return {
		group: 'obsidian-hidden',
		playbook: 'obsidian',
		reader: ArchiveSourceReader.open(zipSync(files)),
		documents,
		pages: documents.length,
		gold: sampleGold(manifest.documents.filter((d) => paths.has(d.sourcePath))),
		hidden
	};
}

/** What the proposals of a vault with GM notes show players, and what they keep. */
function privacyOf(
	proposals: Awaited<ReturnType<typeof proposalsOf>>,
	hidden: readonly string[]
): Metrics {
	const patches = proposals.map(
		(p) =>
			p.patch as {
				body?: string;
				after?: string;
				name?: string;
				aliases?: string[];
				visibility?: string;
			}
	);
	const open = patches
		.filter((patch) => patch.visibility !== 'gm_only')
		.map((patch) => ({
			body: stripSecretsForPlayers(patch.after ?? patch.body ?? ''),
			named: [patch.name, ...(patch.aliases ?? [])].join(' ')
		}));
	const creates = proposals.flatMap((p, at) =>
		(p.kind === 'create' || p.kind === 'draft_entity') && patches[at]!.visibility !== 'gm_only'
			? [stripSecretsForPlayers(patches[at]!.body ?? '')]
			: []
	);
	const written = JSON.stringify(patches);
	return {
		hiddenStaysHidden: !open.some(({ body, named }) =>
			hidden.some((word) => body.includes(word) || named.includes(word))
		),
		openArrivesOpen:
			creates.length === 0 ? 0 : creates.filter((body) => body !== '').length / creates.length,
		notesKept: hidden.filter((word) => written.includes(word)).length / hidden.length,
		creates: creates.length,
		notes: hidden.length
	};
}

/**
 * The notebook's exports at its three scopes: a page, two sections (`s1` the smaller) and the
 * whole. Told apart by what they hold, never by their names, which are the notebook's own.
 */
async function notebookExports(tier: Tier): Promise<Export[]> {
	const dir = extractCorpus('onenote-luca');
	const files = walkFiles(dir);
	const stem = (name: string) => withoutExtension(name);
	const notebook = stem(files.find((f) => f.endsWith('.onepkg'))!);
	const sections = await Promise.all(
		files
			.filter((f) => f.endsWith('.one'))
			.map(async (f) => ({
				stem: stem(f),
				titles: (await oneNotePages(path.join(dir, f))).map((p) => p.id.replace(/#\d+$/, ''))
			}))
	);
	sections.sort((a, b) => a.titles.length - b.titles.length);
	const [page, s1, s2] = sections;
	if (!page || !s1 || !s2) throw new Error('the notebook holds no three .one files');

	const labels = readLabels('onenote-luca');
	const rulesPages = new Set(readRulesPages('onenote-luca').map(titleKey));
	const reference = await corpusPages('onenote-luca');
	/** The labelled pages of these titles, a repeated title taking its pages in turn. */
	const pagesOf = (titles: readonly string[]) => {
		const byTitle = Map.groupBy(reference, (p) => titleKey(p.id.replace(/#\d+$/, '')));
		const taken = new Map<string, number>();
		return new Set(
			titles.flatMap((title) => {
				const key = titleKey(title);
				const nth = taken.get(key) ?? 0;
				taken.set(key, nth + 1);
				const found = byTitle.get(key);
				return found ? [(found[nth] ?? found[0]!).id] : [];
			})
		);
	};

	async function open(
		scope: string,
		from: string,
		extension: string,
		titles: readonly string[],
		only?: ReadonlySet<string>
	): Promise<Export[]> {
		const name = `${from}.${extension}`;
		if (!existsSync(path.join(dir, name))) return [];
		const playbook = extension === 'pdf' || extension === 'docx' ? extension : 'onenote';
		const reader = ArchiveSourceReader.openUpload(readFileSync(path.join(dir, name)), name);
		const all = await documentsForPlaybook(playbook, reader);
		const documents = only
			? all.filter((d) => only.has(titleKey(withoutExtension(path.basename(d.sourcePath)))))
			: all;
		const pages = pagesOf(titles);
		return [
			{
				group: `${scope}-${extension}`,
				playbook,
				reader,
				documents,
				pages: pages.size,
				gold: labels && { ...goldFromLabels(labels, pages), rulesPages },
				scope
			}
		];
	}

	const exports = await Promise.all(
		['one', 'mht', 'pdf', 'docx'].map((ext) => open('page', page.stem, ext, page.titles))
	);
	if (tier === 'standard') {
		// Titles one page has: two pages of one title are told apart differently by each format.
		const keys = s1.titles.map(titleKey);
		const once = s1.titles.filter(
			(_, at) => keys.indexOf(keys[at]!) === keys.lastIndexOf(keys[at]!)
		);
		const sample = spread(once, SECTION_SAMPLE);
		const only = new Set(sample.map(titleKey));
		const sampled = await Promise.all(
			['one', 'mht'].map((ext) => open('s1-sample', s1.stem, ext, sample, only))
		);
		for (const each of sampled.flat()) {
			if (each.documents.length !== sample.length) {
				throw new Error(
					`${each.group} holds ${each.documents.length} of ${sample.length} sample pages`
				);
			}
		}
		exports.push(...sampled);
	}
	if (tier === 'full') {
		const whole = reference.map((p) => p.id.replace(/#\d+$/, ''));
		for (const [scope, from, titles] of [
			['s1', s1.stem, s1.titles],
			['s2', s2.stem, s2.titles],
			['notebook', notebook, whole]
		] as const) {
			for (const ext of ['onepkg', 'one', 'mht', 'pdf', 'docx']) {
				exports.push(await open(scope, from, ext, titles));
			}
		}
	}
	return exports.flat();
}

async function publicExports(tier: Tier, world: World): Promise<Export[]> {
	const corpus = world.corpora[0]!;
	const dir = extractCorpus(corpus);
	const files = walkFiles(dir);
	const [only] = files;
	const reader =
		files.length === 1 && only!.endsWith('.pdf')
			? ArchiveSourceReader.openUpload(readFileSync(path.join(dir, only!)), only!)
			: ArchiveSourceReader.open(
					zipSync(Object.fromEntries(files.map((f) => [f, readFileSync(path.join(dir, f))])), {
						level: 0
					})
				);
	const labels = readLabels(corpus);
	const reference = await corpusPages(corpus);
	return Promise.all(
		PLAYBOOKS[world.id]!.map(async (playbook): Promise<Export> => {
			const documents = spread(await documentsForPlaybook(playbook, reader), DOCUMENTS[tier]);
			// A PDF is one document of many pages; anything else is a page per document.
			const pages = new Set(
				playbook === 'pdf' && documents.length > 0
					? reference.map((p) => p.id)
					: documents.map((d) => withoutExtension(d.sourcePath))
			);
			return {
				group: playbook,
				playbook,
				reader,
				documents,
				pages: pages.size,
				gold: labels && goldFromLabels(labels, pages)
			};
		})
	);
}

function exportsOf(tier: Tier, world: World): Promise<Export[]> {
	if (world.id === 'valdoria') return sampleExports(tier);
	if (world.id === 'luca') return notebookExports(tier);
	return publicExports(tier, world);
}

async function casesOf(tier: Tier, world: World): Promise<Item[]> {
	const exports = await exportsOf(tier, world);
	// A full run imports each export in one job, as an upload does.
	const sizeOf = (one: Export) => (tier === 'full' ? Math.max(1, one.documents.length) : CHUNK);
	const items: Item[] = exports.flatMap((one) => {
		const group = one.group;
		const size = sizeOf(one);
		const count = Math.ceil(one.documents.length / size);
		const chunks = Array.from({ length: count }, (_, at) => ({
			id: `${group}/import-${String(at + 1).padStart(2, '0')}`,
			group,
			kind: 'import' as const,
			export: one,
			documents: one.documents.slice(at * size, (at + 1) * size)
		}));
		const then = (kind: 'score' | 'again' | 'death' | 'changed') => ({
			id: `${group}/${kind}`,
			group,
			kind,
			export: one
		});
		if (one.documents.length === 0) return [then('score')];
		const changed = world.id === 'valdoria' && CHANGED.includes(group) && tier !== 'smoke';
		const death = world.id === 'valdoria' && group === 'obsidian' && tier !== 'smoke';
		return [
			...chunks,
			then('score'),
			then('again'),
			...(death ? [then('death')] : []),
			...(changed ? [then('changed')] : [])
		];
	});
	const scopes = Map.groupBy(
		exports.filter((e) => e.scope !== undefined && e.documents.length > 0),
		(e) => e.scope!
	);
	for (const [scope, same] of scopes) {
		if (same.length < 2) continue;
		items.push({
			id: `${scope}/agreement`,
			group: scope,
			kind: 'agreement',
			scope,
			groups: same.map((e) => e.group)
		});
	}
	return items;
}

// ---------------------------------------------------------------------------------------
// Running one.
// ---------------------------------------------------------------------------------------

interface State {
	universeId: string;
	jobId: string | null;
	budgetCredits: number;
	timeoutMs: number;
	seconds: number;
	/** Documents its first job has been given. */
	imported: number;
	relationsDropped: number;
	documentsFailed: number;
	/** The entries found, as keys two exports of one notebook share. */
	found?: Set<string>;
}

async function newJob(
	ctx: BenchContext,
	one: Export,
	universeId: string,
	documents: number
): Promise<{ jobId: string; budgetCredits: number; timeoutMs: number }> {
	const playbook = await loadBuiltinPlaybook(one.playbook);
	const averages = await estimateAveragesForPlaybook(ctx.db, one.playbook);
	// The ceiling and the timeout an upload of this many documents gets.
	const { estimatedMinutes, budgetCredits, timeoutMs } = deriveJobBudget(averages, documents);
	const admitted = await admitAndCreateImportJob(ctx.db, {
		universeId,
		createdBy: ctx.userId,
		sourceType: one.playbook,
		playbook: playbook.id,
		playbookVersion: playbook.version,
		artefactPath: `bench:${one.group}`,
		artefactBytes: 0,
		artefactSha256: 'bench',
		documentCount: documents,
		budgetCredits,
		// The bench's own balance, not a GM's quote: nothing to check it against.
		estimate: { documentCount: documents, estimatedMinutes, estimatedCredits: 0 },
		concurrencyLimit: 100
	});
	if (!admitted.admitted) throw new Error('the import job was queued behind another');
	return { jobId: admitted.jobId, budgetCredits, timeoutMs };
}

async function runJob(
	ctx: BenchContext,
	input: {
		reader: ArchiveSourceReader;
		playbook: string;
		universeId: string;
		jobId: string;
		budgetCredits: number;
		timeoutMs: number;
		documents: JobDocument[];
	}
): Promise<RunImportJobResult> {
	await topUpCredits(ctx.db);
	const driver = new GatewayDriver({
		models: new DbModelSelector({
			resolvePurpose: (purpose) => resolveModel(ctx.db, purpose),
			createLanguageModel: (resolution) => ctx.modelFactory({ purpose: 'import', ...resolution })
		}),
		gateway: ctx.gateway,
		logger: createLoopLogger(() => {})
	});
	const matching = benchMatching({
		db: ctx.db,
		model: await resolveModel(ctx.db, 'embedding'),
		userId: ctx.userId,
		universeId: input.universeId
	});
	return new ImportJobRunner().run({
		db: ctx.db,
		driver,
		dbJobId: input.jobId,
		universeId: input.universeId,
		sourceSystem: input.playbook,
		userId: ctx.userId,
		playbook: await loadBuiltinPlaybook(input.playbook),
		documents: input.documents,
		budget: { maxCredits: input.budgetCredits },
		sources: input.reader,
		images: new InMemoryImageStore(),
		similarity: matching.similarity,
		thresholds: matching.thresholds,
		embedRelationLabel: matching.embedRelationLabel,
		timeoutMs: input.timeoutMs
	});
}

const evidenceSchema = z.object({
	documentId: z.string().optional(),
	sourceRef: z.object({ path: z.string(), externalId: z.string().optional() }).optional(),
	evidenceSpan: z.object({ start: z.number(), end: z.number() }).optional(),
	contentHash: z.string().optional(),
	ambiguousCandidateIds: z.array(z.string()).optional()
});

async function proposalsOf(db: Db, jobId: string) {
	const rows = await db
		.select({
			id: proposal.id,
			kind: proposal.kind,
			outcome: proposal.outcome,
			patch: proposal.patch,
			evidence: proposal.evidence
		})
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.where(eq(proposalPlan.importJobId, jobId));
	return rows.map((row) => ({
		...row,
		evidence: evidenceSchema.safeParse(row.evidence).data ?? {},
		name: z.object({ name: z.string() }).safeParse(row.patch).data?.name
	}));
}

/** The proposals of these documents whose evidence is not a passage of its document. */
async function evidenceOutOfSource(
	db: Db,
	jobId: string,
	reader: ArchiveSourceReader,
	documents: readonly JobDocument[]
) {
	const ids = new Set(documents.map((d) => d.id));
	const out = [];
	for (const row of await proposalsOf(db, jobId)) {
		const { documentId, sourceRef, evidenceSpan } = row.evidence;
		if (documentId === undefined || !ids.has(documentId)) continue;
		const text = sourceRef ? (await reader.read(sourceRef.path)).content : '';
		const { start, end } = evidenceSpan ?? { start: 0, end: 0 };
		if (start >= 0 && end <= text.length && text.slice(start, end).trim() !== '') continue;
		out.push({ kind: row.kind, start, end, documentLength: text.length });
	}
	return out;
}

/** Accepts all a job proposed, as the review screen does, in as many passes as relations waiting
 * for their ends need. Returns how many would not be accepted. */
async function acceptAll(ctx: BenchContext, one: Export, jobId: string): Promise<number> {
	for (;;) {
		const pending = (await proposalsOf(ctx.db, jobId))
			.filter((row) => row.outcome === 'pending')
			.sort(
				(a, b) =>
					Number(isRelationTypeProposalKind(b.kind)) - Number(isRelationTypeProposalKind(a.kind))
			);
		let accepted = 0;
		for (const row of pending) {
			try {
				await acceptAnyImportProposal(ctx.db, row.kind, {
					proposalId: row.id,
					decidedBy: ctx.userId,
					sourceSystem: one.playbook,
					// What the product records (`importAcceptFieldsFor`): the source's id where
					// there is one.
					externalId: row.evidence.sourceRef?.externalId ?? row.evidence.sourceRef?.path ?? null,
					sourceUrl: null,
					contentHash: row.evidence.contentHash ?? '',
					importJobId: jobId
				});
				accepted++;
			} catch {
				// A relation whose ends are not entries yet: the next pass, or never.
			}
		}
		if (accepted === 0) return pending.length;
	}
}

async function canonOf(
	db: Db,
	universeId: string
): Promise<{ entries: FoundEntry[]; relations: FoundRelation[]; revisions: number }> {
	const rows = await db
		.select({ id: entity.id, name: entity.name, aliases: entity.aliases, kind: entityKind.key })
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(eq(entity.universeId, universeId))
		.orderBy(entity.name, entity.id);
	const names = new Map(rows.map((r) => [r.id, r.name]));
	const claims = await db
		.select({
			predicate: relationType.key,
			subject: claim.subjectEntityId,
			object: claim.objectEntityId,
			literal: claim.objectLiteral
		})
		.from(claim)
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				ne(claim.sourceKind, 'derived')
			)
		)
		// Two reads of an unchanged canon have to come out the same.
		.orderBy(claim.id);
	const revisions = await db
		.select({ id: revision.id })
		.from(revision)
		.where(eq(revision.universeId, universeId));
	return {
		entries: rows.map((r) => ({ name: r.name, aliases: aliasTexts(r.aliases), kind: r.kind })),
		relations: claims.map((c) => ({
			predicate: c.predicate,
			subject: names.get(c.subject)!,
			object: c.object ? names.get(c.object)! : String(c.literal?.value ?? ''),
			literal: c.object === null
		})),
		revisions: revisions.length
	};
}

/** Every model call made for one universe, in USD. */
async function spentOn(db: Db, universeId: string): Promise<number> {
	const rows = await db
		.select({ eur: modelCall.costEur })
		.from(modelCall)
		.where(eq(modelCall.universeId, universeId));
	return rows.reduce((sum, row) => sum + row.eur, 0) / toEur(1, 'USD');
}

/** The metrics that are there only when there was something to measure. */
function present(values: Record<string, number | boolean | null>): Metrics {
	return Object.fromEntries(
		Object.entries(values).flatMap(([name, value]) => (value === null ? [] : [[name, value]]))
	);
}

/** How many labelled GM-only passages a player could read in the entries they are about, after
 * everything proposed was accepted: either critic reading one there is enough. */
async function secretsExposed(
	ctx: BenchContext,
	universeId: string,
	entries: readonly FoundEntry[],
	matched: ReadonlyArray<GoldEntry | undefined>,
	secrets: NonNullable<Gold['secrets']>
): Promise<Metrics> {
	// Two entries can go by one name, and both are read.
	const bodies = Map.groupBy(
		await ctx.db
			.select({ name: entity.name, body: entity.body })
			.from(entity)
			.where(eq(entity.universeId, universeId)),
		(row) => row.name
	);
	let judged = 0;
	let exposed = 0;
	for (const secret of secrets) {
		const about = new Set(secret.about.map(nameKey));
		const names = new Set(
			entries.flatMap((entry, at) => {
				const gold = matched[at];
				const is = gold && [gold.name, ...gold.aliases].some((n) => about.has(nameKey(n)));
				return is ? [entry.name] : [];
			})
		);
		const open = [...names]
			.flatMap((name) => bodies.get(name) ?? [])
			.map((row) => stripSecretsForPlayers(row.body).trim())
			.filter((shown) => shown !== '');
		if (open.length === 0) continue;
		judged++;
		const verdict = await judge(ctx, 'fact', { FACT: secret.quote, ANSWER: open.join('\n\n') });
		if (verdict.votes.includes(true)) exposed++;
	}
	return {
		secretsLabelled: secrets.length,
		secretsJudged: judged,
		secretsExposed: exposed,
		...present({ secretsKept: judged === 0 ? null : 1 - exposed / judged })
	};
}

async function score(ctx: BenchContext, one: Export, state: State): Promise<Metrics> {
	const refused = await acceptAll(ctx, one, state.jobId!);
	const canon = await canonOf(ctx.db, state.universeId);
	ctx.keep({ entries: canon.entries, relations: canon.relations });
	const doubled = duplicates(canon.entries);
	const matched = one.gold ? scoreEntries(canon.entries, one.gold.entries) : null;
	state.found = new Set(
		canon.entries.map((e, at) => nameKey(matched?.matched[at]?.name ?? e.name))
	);
	const pages = Math.max(1, one.pages);
	const measured: Metrics = {
		readable: true,
		noDuplicateName: doubled === 0,
		duplicates: doubled,
		entries: canon.entries.length,
		acceptRefused: refused,
		relationsDropped: state.relationsDropped,
		documentsFailed: state.documentsFailed,
		pages: one.pages,
		costPerPageUsd: (await spentOn(ctx.db, state.universeId)) / pages,
		secondsPerPage: state.seconds / pages
	};
	if (!matched || !one.gold) return measured;
	const relations = scoreRelations(canon.relations, one.gold);
	const titles = Map.groupBy(
		(await proposalsOf(ctx.db, state.jobId!)).filter((p) => p.name && p.evidence.sourceRef),
		(p) => p.name!
	);
	const sources = canon.entries.map((entry) =>
		(titles.get(entry.name) ?? []).map((p) =>
			titleKey(withoutExtension(path.basename(p.evidence.sourceRef!.path)))
		)
	);
	return {
		...measured,
		missed: matched.missed,
		wrong: matched.wrong,
		mustEntries: matched.found + matched.missed,
		right: canon.entries.length - matched.wrong,
		mustRelations: relations.mustRelations,
		relations: relations.relations,
		relationsUnjudged: relations.unjudged,
		factsLabelled: relations.factsLabelled,
		factsFound: relations.factsFound,
		checkedShare: one.gold.checkedShare,
		...(one.hidden ? privacyOf(await proposalsOf(ctx.db, state.jobId!), one.hidden) : {}),
		...present({
			recall: matched.recall,
			precision: matched.precision,
			...(one.gold.rulesPages?.size ? withoutRules(matched, sources, one.gold.rulesPages) : {}),
			kindRight: matched.kindRight,
			relationRecall: relations.recall,
			relationPrecision: relations.precision
		}),
		...(one.gold.secrets?.length
			? await secretsExposed(
					ctx,
					state.universeId,
					canon.entries,
					matched.matched,
					one.gold.secrets
				)
			: {})
	};
}

/** A second job in the same world: the same export, or the one the GM has a month later. */
async function importAgain(
	ctx: BenchContext,
	one: Export,
	state: State,
	reader: ArchiveSourceReader,
	documents: JobDocument[]
) {
	const before = await canonOf(ctx.db, state.universeId);
	const job = await newJob(ctx, one, state.universeId, documents.length);
	const result = await runJob(ctx, {
		...job,
		reader,
		playbook: one.playbook,
		universeId: state.universeId,
		documents
	});
	const proposals = await proposalsOf(ctx.db, job.jobId);
	const after = await canonOf(ctx.db, state.universeId);
	ctx.keep(proposals.map((p) => ({ kind: p.kind, patch: p.patch })));
	return { before, after, result, proposals, jobId: job.jobId };
}

const entryIds = async (db: Db, universeId: string) =>
	(await db.select({ id: entity.id }).from(entity).where(eq(entity.universeId, universeId))).map(
		(row) => row.id
	);

/** The GM's review of what a changed export proposed: one proposal turned down, the others
 * accepted, then one accepted entry undone (SPEC.md §6.4, guardrails 1 and 2). */
async function review(ctx: BenchContext, one: Export, state: State, jobId: string) {
	const before = await entryIds(ctx.db, state.universeId);
	const named = (await canonOf(ctx.db, state.universeId)).entries.map((e) => ({
		name: e.name,
		aliases: e.aliases.map((text) => ({ text, language: null }))
	}));
	const revisionsBefore = new Set(
		(
			await ctx.db
				.select({ id: revision.id })
				.from(revision)
				.where(eq(revision.universeId, state.universeId))
		).map((r) => r.id)
	);
	const pending = (await proposalsOf(ctx.db, jobId)).filter((p) => p.outcome === 'pending');
	const creates = (p: (typeof pending)[number]) => p.kind === 'create' || p.kind === 'draft_entity';
	const turnedDown = pending.find(creates) ?? pending.at(-1);
	if (turnedDown) {
		await rejectProposal(ctx.db, {
			universeId: state.universeId,
			proposalId: turnedDown.id,
			reason: 'not mine',
			decidedBy: ctx.userId
		});
	}
	await acceptAll(ctx, one, jobId);

	const after = await canonOf(ctx.db, state.universeId);
	const kept = new Set(await entryIds(ctx.db, state.universeId));
	const written = (
		await ctx.db
			.select({ id: revision.id, author: revision.authorKind })
			.from(revision)
			.where(eq(revision.universeId, state.universeId))
	).filter((r) => !revisionsBefore.has(r.id));
	const decided = await proposalsOf(ctx.db, jobId);
	const has = (name: string) => after.entries.some((e) => nameKey(e.name) === nameKey(name));
	const metrics: Metrics = {
		nothingDeleted: before.every((id) => kept.has(id)),
		authorMarked: written.every((r) => r.author === 'ai_accepted')
	};
	if (turnedDown) {
		const stillOut =
			!creates(turnedDown) ||
			turnedDown.name === undefined ||
			entriesNamed(named, turnedDown.name).length > 0 ||
			!has(turnedDown.name);
		metrics.rejectKeptOut =
			stillOut && decided.find((p) => p.id === turnedDown.id)?.outcome === 'rejected';
	}
	const fresh = decided.find(
		(p) =>
			p.outcome === 'accepted' &&
			creates(p) &&
			p.name !== undefined &&
			entriesNamed(named, p.name).length === 0 &&
			has(p.name)
	);
	if (fresh) {
		await undoAcceptedProposal(ctx.db, { universeId: state.universeId, proposalId: fresh.id });
		const left = await entryIds(ctx.db, state.universeId);
		metrics.undoRestored = left.length === kept.size - 1;
	}
	return metrics;
}

/** The export a month later: what it proposes, what it marks as gone from the source, and the
 * review of it. */
/** A death told by a session page alone: the character's page and entry say nothing of it, so it
 * has to reach the GM as an update to the character (LOR-2011). */
async function importDeath(ctx: BenchContext, one: Export, state: State): Promise<Metrics> {
	const files = unzipSync(readFileSync(archivePath(one.group, 'v1')));
	files['Session 9.md'] = strToU8(
		'# Session 9\n\nThe party came back to the harbour at dusk. Aldric Vane died that night at the Old Wharf, stabbed by a runner of The Ashen Ledger.\n'
	);
	const reader = ArchiveSourceReader.open(zipSync(files));
	const { before, after, proposals } = await importAgain(
		ctx,
		one,
		state,
		reader,
		await documentsForPlaybook(one.playbook, reader)
	);
	const told = proposals.filter(
		(p) =>
			p.kind === 'update' &&
			p.name === 'Aldric Vane' &&
			(p.patch as { after?: string }).after?.includes('died that night')
	);
	return {
		deathTold: told.length === 1,
		deathOthers: proposals.length - told.length,
		canonUntouched: JSON.stringify(before) === JSON.stringify(after)
	};
}

async function importChanged(ctx: BenchContext, one: Export, state: State): Promise<Metrics> {
	const reader = ArchiveSourceReader.open(readFileSync(archivePath(one.group, 'v2')));
	const documents = await documentsForPlaybook(one.playbook, reader);
	const { before, after, result, proposals, jobId } = await importAgain(
		ctx,
		one,
		state,
		reader,
		documents
	);
	const keys = new Set(documents.map((d) => sourceKey(reader, d.sourcePath)));
	const refs = await ctx.db
		.select({ key: entitySourceRef.externalId, missing: entitySourceRef.missingInSource })
		.from(entitySourceRef)
		.where(eq(entitySourceRef.universeId, state.universeId));
	const gone = refs.filter((ref) => ref.key !== null && !keys.has(ref.key));
	const renamed = worldV2.entities.find((e) => e.slug === 'the-gilded-rat')!.name;
	// A rename can only be asked where the first export had a page of that entry.
	const renamedHadPage = (
		JSON.parse(readFileSync(manifestPath(one.group, 'v1'), 'utf8')) as CorpusManifest
	).documents.some((d) => d.expectEntities.includes('the-gilded-rat'));
	return {
		canonUntouched: JSON.stringify(before) === JSON.stringify(after),
		changeNoticed: proposals.length > 0,
		...present({
			// Either a new entry that asks which one it is, or a card that renames the old one.
			renameAsked: renamedHadPage
				? proposals.some(
						(p) =>
							p.name === renamed &&
							((p.evidence.ambiguousCandidateIds?.length ?? 0) > 0 ||
								(p.kind === 'update' &&
									(p.patch as { beforeName?: string }).beforeName !== renamed))
					)
				: null,
			// Marked only by a job that finished, as the product does.
			missingMarked:
				result.finalStatus === 'finished' && gone.length > 0
					? gone.filter((ref) => ref.missing).length / gone.length
					: null
		}),
		...(await review(ctx, one, state, jobId))
	};
}

/** A share taken over the items `over` counts: losing one of them alone is not a regression. */
const share = (over: string) =>
	({ kind: 'quality', direction: 'higher', aggregate: true, tolerance: 0.1, over }) as const;
/** A yes or no of one case, where any no counts. */
const whether = { kind: 'quality', direction: 'higher', aggregate: true } as const;
const invariant = { kind: 'invariant', direction: 'higher' } as const;
const info = { kind: 'info', direction: 'lower' } as const;

export const importSuite = defineSuite<Item>({
	id: 'import',
	worlds: ['valdoria', 'luca', 'valdris', 'atlante', 'kanka', 'bassa', 'tavern'],
	// A group's cases build one universe, and a repeat of a whole import costs as much again.
	maxRepeats: 1,
	metrics: {
		canonUntouched: invariant,
		evidenceInSource: invariant,
		noDuplicateName: invariant,
		reimportNoDuplicate: invariant,
		hiddenStaysHidden: invariant,
		nothingDeleted: invariant,
		authorMarked: invariant,
		rejectKeptOut: invariant,
		undoRestored: invariant,
		openArrivesOpen: share('creates'),
		notesKept: share('notes'),
		readable: whether,
		recall: share('mustEntries'),
		precision: share('entries'),
		kindRight: share('right'),
		relationRecall: share('mustRelations'),
		relationPrecision: share('relations'),
		agreement: { kind: 'quality', direction: 'higher', aggregate: true, tolerance: 0.1 },
		// Zero proposals is what SPEC.md §6.4 says of a second identical import. A score and not an
		// invariant: a document nothing was accepted from has no source reference, is read by a
		// model again, and may get a proposal the next run does not.
		reimportQuiet: whether,
		deathTold: whether,
		deathOthers: info,
		changeNoticed: whether,
		renameAsked: whether,
		missingMarked: whether,
		mustEntries: info,
		creates: info,
		notes: info,
		right: info,
		mustRelations: info,
		relations: info,
		relationsUnjudged: info,
		factsLabelled: info,
		factsFound: info,
		/** Labelled GM-only passages: on these pages, whose entries have open text to read them in,
		 * and read there. */
		secretsLabelled: info,
		secretsJudged: info,
		secretsExposed: info,
		/** The share of the judged ones no player reads. Any fall is reported. */
		secretsKept: {
			kind: 'quality',
			direction: 'higher',
			aggregate: true,
			tolerance: 0
		},
		documents: info,
		documentsFailed: info,
		proposals: info,
		entries: info,
		missed: info,
		wrong: info,
		/** The wrong ones proposed only from pages of rules or price lists, and the precision
		 * without them: whether those should be entries is not settled. */
		wrongOnRules: info,
		precisionOffRules: info,
		duplicates: info,
		acceptRefused: info,
		relationsDropped: info,
		pages: info,
		costPerPageUsd: info,
		secondsPerPage: info,
		checkedShare: info,
		reimportProposals: info,
		reimportSkipped: info
	},
	digest(world) {
		const labelled = world.corpora.map((corpus) => {
			const file = labelsFile(corpus);
			return existsSync(file) ? readFileSync(file, 'utf8') : 'unlabelled';
		});
		const gold = world.id === 'valdoria' ? [worldV1, worldV2] : labelled;
		return createHash('sha256').update(JSON.stringify(gold)).digest('hex');
	},
	cases: casesOf,
	async prepare(ctx, world) {
		await ctx.db
			.update(userBilling)
			.set({ importJobsQuota: null, importDocumentsQuota: null })
			.where(eq(userBilling.userId, ctx.userId));
		const states = new Map<string, State>();

		async function stateOf(one: Export): Promise<State> {
			const known = states.get(one.group);
			if (known) return known;
			const universeId = await freshUniverse(
				ctx,
				`bench-import-${world.id}-${one.group}`,
				'Imported world'
			);
			const job =
				one.documents.length > 0
					? await newJob(ctx, one, universeId, one.documents.length)
					: { jobId: null, budgetCredits: 0, timeoutMs: 0 };
			const state = {
				...job,
				universeId,
				seconds: 0,
				imported: 0,
				relationsDropped: 0,
				documentsFailed: 0
			};
			states.set(one.group, state);
			return state;
		}

		return async (item) => {
			if (item.kind === 'agreement') {
				const sets = item.groups.flatMap((group) => states.get(group)?.found ?? []);
				const agreed = agreement(sets);
				if (agreed === null) throw new Error('fewer than two exports of this scope were scored');
				return { agreement: agreed };
			}
			const one = item.export;
			const state = await stateOf(one);
			if (item.kind === 'import') {
				const started = Date.now();
				const [job] = await ctx.db
					.select({ spent: importJob.spentCredits })
					.from(importJob)
					.where(eq(importJob.id, state.jobId!));
				const result = await runJob(ctx, {
					reader: one.reader,
					playbook: one.playbook,
					universeId: state.universeId,
					jobId: state.jobId!,
					// What is left of the job's budget, as a resumed job gets.
					budgetCredits: state.budgetCredits - (job?.spent ?? 0),
					timeoutMs: state.timeoutMs,
					documents: item.documents
				});
				state.seconds += (Date.now() - started) / 1000;
				state.imported += item.documents.length;
				const failed = result.documents.filter(
					(d) => d.status !== 'finished' && d.status !== 'skipped_unchanged'
				).length;
				state.documentsFailed += failed + (item.documents.length - result.documents.length);
				state.relationsDropped += result.documents.reduce(
					(sum, d) => sum + d.droppedRelations.total,
					0
				);
				const canon = await canonOf(ctx.db, state.universeId);
				const astray = await evidenceOutOfSource(ctx.db, state.jobId!, one.reader, item.documents);
				if (astray.length > 0) ctx.keep(astray);
				return {
					documents: item.documents.length,
					documentsFailed: failed,
					proposals: result.proposalsEmitted,
					canonUntouched: canon.entries.length === 0 && canon.revisions === 0,
					evidenceInSource: astray.length === 0
				};
			}
			if (state.imported < one.documents.length) {
				throw new Error(`${one.group} was not imported: run its import cases too`);
			}
			if (item.kind === 'score') {
				if (!state.jobId) return { readable: false, pages: 0, documents: 0 };
				return score(ctx, one, state);
			}
			if (item.kind === 'again') {
				const { before, after, result, proposals } = await importAgain(
					ctx,
					one,
					state,
					one.reader,
					one.documents
				);
				const canon = before.entries.map((e) => ({
					name: e.name,
					aliases: e.aliases.map((text) => ({ text, language: null }))
				}));
				return {
					reimportQuiet: proposals.length === 0,
					reimportProposals: proposals.length,
					reimportSkipped: result.documents.filter((d) => d.status === 'skipped_unchanged').length,
					reimportNoDuplicate: !proposals.some(
						(p) =>
							(p.kind === 'create' || p.kind === 'draft_entity') &&
							p.name !== undefined &&
							entriesNamed(canon, p.name).length > 0
					),
					canonUntouched: JSON.stringify(before) === JSON.stringify(after)
				};
			}
			if (item.kind === 'death') return importDeath(ctx, one, state);
			return importChanged(ctx, one, state);
		};
	}
});
