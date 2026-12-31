/**
 * Issue #613, end to end: a first import of a page hierarchy, where both ends of every
 * parent/subpage relation are entries the same job is only proposing.
 *
 * **Why this file exists as well as `packages/db/test/relation-endpoint-proposals.test.ts`.**
 * That one owns the four transitions of the endpoint pointer at the layer that writes them.
 * This one owns the question the issue was actually filed about: does the merge engine still
 * throw the relation away. Measured on a real notebook, it threw away 203 of 203, so the
 * defended property here is that a document proposing two new entries and the link between
 * them produces a `relation` proposal at all, and that the GM can then accept it.
 *
 * Every case fails on the commit before this issue: `materializeDocumentProposals` dropped a
 * relation whose endpoint was not already a real entity, counted it, and moved on.
 *
 * **What is real and what is scripted.** The driver is the real `GatewayDriver` against a
 * `MockLanguageModelV4` scripting the tool calls a model makes, exactly the substitution
 * `job-runner-guards.test.ts` makes and for the same reason: this is a test of the engine's
 * decision given an extraction, not of the extraction. The playbook, the tool surface, the
 * merge engine, the plan writer and Postgres are all real. `part of` is the shipped
 * catalogue's own label and admits place -> place, so `resolveRelationType` returns
 * `existing` on rung 1 and no vocabulary question stands between the relation and the queue,
 * which keeps every assertion below about this issue rather than about decision K1.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel } from 'ai';
import {
	acceptProposal,
	acceptRelationTypeProposal,
	closeDb,
	eq,
	rejectProposal,
	RelationEndpointNotAcceptedError,
	RELATION_ENDPOINT_REJECTED,
	getImportJob,
	type Db
} from '@canonry/db';
import {
	operationPrice,
	proposal as proposalTable,
	proposalPlan,
	claim,
	entity,
	SHIPPED_ENTITY_KIND_ID,
	relationType,
	universe,
	user
} from '@canonry/db/schema';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';
import {
	GatewayDriver,
	type GatewayWrapper,
	type ImportModel,
	type ModelSelector
} from './gateway-driver.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { InMemorySourceReader } from './sources.js';
import { InMemoryImageStore } from './images.js';
import { admitAndCreateImportJob, ImportJobRunner, importJobLeftPassages } from './job-runner.js';
import { MATCH_THRESHOLDS, normalizeForMatching } from './matching.js';
import { importRationaleOf } from '@canonry/copilot';
import type { SimilarityFn } from './matching.js';
import type { Embedder } from '@canonry/copilot';

const IDENTITY_GATEWAY: GatewayWrapper = (model) => model;
const TEST_PARAMS = { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 };

/** Zero vectors, so `resolveRelationType`'s semantic rung never fires and every case here
 * turns on rung 1's exact catalogue match, which is the deterministic one. */
const stubEmbedRelationLabel: Embedder = async (texts) => texts.map(() => [0, 0, 0]);

/** Same-name is the same entity, nothing else is. Enough for the cross-document fold case
 * and nothing more, which keeps the matcher out of the way of what is being tested. */
const sameName: SimilarityFn = (subject, candidate) =>
	normalizeForMatching(subject.name) === normalizeForMatching(candidate.name) ? 1 : 0;

function usage(inputTotal: number, outputTotal: number) {
	return {
		inputTokens: {
			total: inputTotal,
			noCache: inputTotal,
			cacheRead: undefined,
			cacheWrite: undefined
		},
		outputTokens: { total: outputTotal, text: outputTotal, reasoning: undefined }
	};
}

function toolCallStep(calls: Array<{ id: string; name: string; input: unknown }>) {
	return {
		content: calls.map((call) => ({
			type: 'tool-call' as const,
			toolCallId: call.id,
			toolName: call.name,
			input: JSON.stringify(call.input)
		})),
		finishReason: { unified: 'tool-calls' as const, raw: undefined },
		usage: usage(10, 5),
		warnings: []
	};
}

/** `proposal.patch` and `proposal.evidence` are jsonb, so the compiler knows nothing about
 * them. Narrowed rather than asserted: an assertion here would pass whatever the column
 * actually held straight into an assertion message and read as a shape mismatch. */
function stringField(value: unknown, key: string): string | null {
	if (typeof value !== 'object' || value === null || !(key in value)) return null;
	const field = (value as Record<string, unknown>)[key];
	return typeof field === 'string' ? field : null;
}

function objectField(value: unknown, key: string): unknown {
	if (typeof value !== 'object' || value === null || !(key in value)) return null;
	return (value as Record<string, unknown>)[key];
}

function fixedModelSelector(languageModel: LanguageModel): ModelSelector {
	const resolved: ImportModel = {
		languageModel,
		provider: 'test',
		modelId: 'test-cheap',
		params: TEST_PARAMS
	};
	return { resolve: async () => resolved };
}

interface Page {
	id: string;
	sourcePath: string;
	text: string;
}

interface Entity {
	localId: string;
	type: string;
	name: string;
	summary: string;
	span: { start: number; end: number };
}

interface Link {
	fromLocalId: string;
	toLocalId: string;
	span: { start: number; end: number };
	/** `part of` / `contains` when absent. */
	label?: string;
	inverseLabel?: string;
}

interface Script {
	page: Page;
	entities: Entity[];
	links: Link[];
}

function stepsFor(scripts: Script[]) {
	return scripts.flatMap((script) => [
		toolCallStep([
			{ id: `read-${script.page.id}`, name: 'source_read', input: { path: script.page.sourcePath } }
		]),
		...script.entities.map((e) =>
			toolCallStep([
				{
					id: `entity-${script.page.id}-${e.localId}`,
					name: 'entity_propose',
					input: {
						localId: e.localId,
						type: e.type,
						name: e.name,
						aliases: [],
						summary: e.summary,
						sourceRef: { documentId: script.page.id },
						evidenceSpan: e.span,
						images: []
					}
				}
			])
		),
		...script.links.map((link, i) =>
			toolCallStep([
				{
					id: `link-${script.page.id}-${i}`,
					name: 'relation_propose',
					input: {
						fromLocalId: link.fromLocalId,
						toLocalId: link.toLocalId,
						label: link.label ?? 'part of',
						inverseLabel: link.inverseLabel ?? 'contains',
						cardinality: 'many_to_one',
						sourceRef: { documentId: script.page.id },
						evidenceSpan: link.span
					}
				}
			])
		),
		toolCallStep([
			{
				id: `finish-${script.page.id}`,
				name: 'job_finish',
				input: { outcome: 'completed', summary: '' }
			}
		])
	]);
}

async function fixture(db: Db) {
	await db
		.insert(operationPrice)
		.values({
			operation: 'import.document',
			label: 'Import extraction per document',
			credits: 1,
			kind: 'import'
		})
		.onConflictDoNothing({ target: operationPrice.operation });
	const userId = `w613-${randomUUID().slice(0, 8)}`;
	await db.insert(user).values({
		id: userId,
		name: 'Notebook GM',
		email: `${userId}@canonry.invalid`,
		emailVerified: true
	});
	const [u] = await db
		.insert(universe)
		.values({
			ownerUserId: userId,
			name: 'Alba Grigia',
			slug: `alba-grigia-${randomUUID().slice(0, 8)}`,
			kind: 'homebrew'
		})
		.returning();
	if (!u) throw new Error('fixture setup failed');
	return { userId, universeId: u.id };
}

async function runImport(
	db: Db,
	scripts: Script[],
	playbookId: 'onenote' | 'obsidian' = 'onenote',
	offered: string[] = [],
	seed?: (universeId: string) => Promise<unknown>
) {
	const { userId, universeId } = await fixture(db);
	await seed?.(universeId);
	const playbook = await loadBuiltinPlaybook(playbookId);
	const documents = scripts.map((s) => ({ id: s.page.id, sourcePath: s.page.sourcePath }));
	const admission = await admitAndCreateImportJob(db, {
		universeId,
		createdBy: userId,
		sourceType: playbookId,
		playbook: playbook.id,
		playbookVersion: playbook.version,
		artefactPath: 'notebook.onepkg',
		artefactBytes: 2048,
		artefactSha256: createHash('sha256').update(randomUUID()).digest('hex'),
		documentCount: documents.length,
		budgetCredits: 1000,
		estimate: { documentCount: documents.length, estimatedMinutes: 1, estimatedCredits: 10 },
		// issue #658: a budget no sibling file can spend. `TEST_CONCURRENCY_LIMIT` has why.
		concurrencyLimit: TEST_CONCURRENCY_LIMIT
	});
	expect(admission.admitted).toBe(true);

	const steps = stepsFor(scripts);
	let step = 0;
	const model = new MockLanguageModelV4({
		doGenerate: async (options) => {
			const tie = options.tools?.find((one) => one.name === 'relation_propose');
			offered.push(tie?.type === 'function' ? (tie.description ?? '') : '');
			const next = steps[step++];
			if (!next) throw new Error('the mock model ran out of scripted steps');
			return next;
		}
	});
	const result = await new ImportJobRunner().run({
		db,
		driver: new GatewayDriver({
			parallel: 1,
			gateway: IDENTITY_GATEWAY,
			models: fixedModelSelector(model as unknown as LanguageModel)
		}),
		dbJobId: admission.jobId,
		universeId,
		sourceSystem: playbookId,
		userId,
		playbook,
		documents,
		sources: new InMemorySourceReader({
			files: Object.fromEntries(scripts.map((s) => [s.page.sourcePath, s.page.text]))
		}),
		images: new InMemoryImageStore(),
		budget: { maxCredits: 1000 },
		similarity: sameName,
		thresholds: MATCH_THRESHOLDS,
		embedRelationLabel: stubEmbedRelationLabel,
		timeoutMs: 60_000
	});

	const rows = await db
		.select()
		.from(proposalTable)
		.innerJoin(proposalPlan, eq(proposalTable.planId, proposalPlan.id))
		.where(eq(proposalPlan.importJobId, admission.jobId));
	return {
		result,
		universeId,
		jobId: admission.jobId,
		proposals: rows.map((r) => r.proposal)
	};
}

describe('a first import of a page hierarchy: both ends of every relation are new (issue #613)', () => {
	let db: Db;

	beforeAll(() => {
		db = openTestDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	/** A page and its subpage, each proposed as a new `place`, and the link the folder tree
	 * implies. This is the notebook's whole shape in one document. */
	const HARBOUR: Script = {
		page: {
			id: 'doc-1',
			sourcePath: 'Alba Grigia/Harbour/Docks.htm',
			text: 'The Docks sit under the Harbour district and answer to its warden.'
		},
		entities: [
			{
				localId: 'e1',
				type: 'place',
				name: 'Docks',
				summary: 'The Docks sit under the Harbour district and answer to its warden.',
				span: { start: 0, end: 66 }
			},
			{
				localId: 'e2',
				type: 'place',
				name: 'Harbour',
				summary: 'The Harbour district, which the Docks sit under and whose warden they answer to.',
				span: { start: 4, end: 66 }
			}
		],
		links: [{ fromLocalId: 'e1', toLocalId: 'e2', span: { start: 0, end: 40 } }]
	};

	it('proposes the relation instead of dropping it, with both ends naming the creates', async () => {
		const { result, proposals } = await runImport(db, [HARBOUR]);

		const relations = proposals.filter((p) => p.kind === 'relation');
		expect(relations, 'the link the model was paid to find reaches the queue').toHaveLength(1);
		const link = relations[0]!;
		const creates = proposals.filter((p) => p.kind === 'create');
		expect(creates).toHaveLength(2);
		const byName = new Map(creates.map((c) => [stringField(c.patch, 'name') ?? '', c.id] as const));
		expect(link.targetEntityProposalId).toBe(byName.get('Docks'));
		expect(link.relatedEntityProposalId).toBe(byName.get('Harbour'));
		expect(link.targetEntityId, 'and neither end is an entity yet').toBeNull();
		expect(link.relatedEntityId).toBeNull();

		const [outcome] = result.documents;
		expect(outcome?.droppedRelations, 'deferred, and not counted as a loss').toEqual({
			total: 0,
			bothEndsProposed: 0,
			oneEndProposed: 0,
			noEndProposed: 0,
			selfLoop: 0,
			unworded: 0,
			deferred: 1
		});
	});

	it('carries its own evidence, which is what makes it reviewable at all (guardrail 3)', async () => {
		const { proposals } = await runImport(db, [HARBOUR]);
		const link = proposals.find((p) => p.kind === 'relation');
		expect(stringField(link?.evidence, 'documentId')).toBe('doc-1');
		expect(stringField(objectField(link?.evidence, 'sourceRef'), 'path')).toBe(
			'Alba Grigia/Harbour/Docks.htm'
		);
		expect(objectField(link?.evidence, 'evidenceSpan')).toEqual({ start: 0, end: 40 });
		expect(link?.rationale, 'and a sentence rather than a score').not.toBe('');
	});

	it('is not acceptable until both entries are, and writes canon only on its own accept', async () => {
		const { proposals, universeId } = await runImport(db, [HARBOUR]);
		const link = proposals.find((p) => p.kind === 'relation')!;
		const creates = proposals.filter((p) => p.kind === 'create');

		await expect(acceptProposal(db, { proposalId: link.id })).rejects.toThrow(
			RelationEndpointNotAcceptedError
		);
		await acceptProposal(db, { proposalId: creates[0]!.id });
		await expect(acceptProposal(db, { proposalId: link.id })).rejects.toThrow(
			RelationEndpointNotAcceptedError
		);
		await acceptProposal(db, { proposalId: creates[1]!.id });
		expect(
			await db.select().from(claim).where(eq(claim.universeId, universeId)),
			'both entries accepted, and still nothing in the graph'
		).toEqual([]);

		const accepted = await acceptProposal(db, { proposalId: link.id });
		expect(accepted.outcome).toBe('accepted');
		const written = await db.select().from(claim).where(eq(claim.universeId, universeId));
		expect(written).toHaveLength(1);
		expect(written[0]?.authorKind).toBe('ai_accepted');
	});

	it('settles superseded when the GM rejects one of the entries it needs', async () => {
		const { proposals, universeId } = await runImport(db, [HARBOUR]);
		const link = proposals.find((p) => p.kind === 'relation')!;
		const creates = proposals.filter((p) => p.kind === 'create');

		await rejectProposal(db, {
			universeId: creates[0]!.universeId,
			proposalId: creates[0]!.id,
			reason: null
		});

		const [settled] = await db.select().from(proposalTable).where(eq(proposalTable.id, link.id));
		expect(settled?.outcome).toBe('superseded');
		expect(settled?.rejectReason).toBe(RELATION_ENDPOINT_REJECTED);
		expect(
			await db.select().from(claim).where(eq(claim.universeId, universeId)),
			'and nothing was written on the way out'
		).toEqual([]);
	});

	it('links across two documents, where one end folded onto the other document\u2019s pending create', async () => {
		// Issue #160's fold, which is the second shape an endpoint can be: a document names
		// an entry an earlier document in this same job already proposed, so there is a
		// pending proposal to point at but no entity and no create of its own.
		const first: Script = {
			page: {
				id: 'doc-1',
				sourcePath: 'Alba Grigia/Harbour.htm',
				text: 'The Harbour district runs the whole waterfront.'
			},
			entities: [
				{
					localId: 'a1',
					type: 'place',
					name: 'Harbour',
					summary: 'The Harbour district runs the whole waterfront.',
					span: { start: 0, end: 47 }
				}
			],
			links: []
		};
		const second: Script = {
			page: {
				id: 'doc-2',
				sourcePath: 'Alba Grigia/Harbour/Fishmarket.htm',
				text: 'The Fishmarket is part of the Harbour and opens before dawn.'
			},
			entities: [
				{
					localId: 'b1',
					type: 'place',
					name: 'Fishmarket',
					summary: 'The Fishmarket is part of the Harbour and opens before dawn.',
					span: { start: 0, end: 60 }
				},
				{
					localId: 'b2',
					type: 'place',
					name: 'Harbour',
					summary: 'The Harbour, which the Fishmarket is part of and which opens before dawn.',
					span: { start: 26, end: 60 }
				}
			],
			links: [{ fromLocalId: 'b1', toLocalId: 'b2', span: { start: 0, end: 40 } }]
		};

		const { proposals, universeId } = await runImport(db, [first, second]);
		const creates = proposals.filter((p) => p.kind === 'create');
		expect(
			creates.map((c) => stringField(c.patch, 'name')).sort(),
			'the second sighting of Harbour folded, so there is one create for it, not two'
		).toEqual(['Fishmarket', 'Harbour']);

		const link = proposals.find((p) => p.kind === 'relation');
		expect(link, 'and the relation across the two documents survived').toBeDefined();
		const harbour = creates.find((c) => stringField(c.patch, 'name') === 'Harbour')!;
		const fishmarket = creates.find((c) => stringField(c.patch, 'name') === 'Fishmarket')!;
		expect(link?.targetEntityProposalId).toBe(fishmarket.id);
		expect(link?.relatedEntityProposalId, 'pointing at the create it folded onto').toBe(harbour.id);

		await acceptProposal(db, { proposalId: harbour.id });
		await acceptProposal(db, { proposalId: fishmarket.id });
		await acceptProposal(db, { proposalId: link!.id });
		expect(await db.select().from(claim).where(eq(claim.universeId, universeId))).toHaveLength(1);
	});

	it('still drops a relation whose end the engine declined, and says which loss that was', async () => {
		// The residue #613 does not recover, and the only one left. `isBareMention` (issue
		// #479) refuses a payload whose name the source only ever mentions inside a link and
		// whose body shares no content word with that source: there is no proposal for that
		// end, so no accept order reaches this relation and only a later import can.
		//
		// An Obsidian note rather than a OneNote page, because that guard is a claim about
		// how the source refers to something and only a format with link syntax lets it be
		// checked (`isBareMention`'s own comment). Which is also why the notebook measured
		// zero of these: nothing in a OneNote export can trip it.
		const script: Script = {
			page: {
				id: 'doc-1',
				sourcePath: 'Vault/Docks.md',
				text: 'The Docks sit under [[Harbour]] and answer to its warden.'
			},
			entities: [
				{
					localId: 'e1',
					type: 'place',
					name: 'Docks',
					summary: 'The Docks sit under Harbour and answer to its warden.',
					span: { start: 0, end: 56 }
				},
				{
					localId: 'e2',
					type: 'place',
					name: 'Harbour',
					summary: 'Un luogo citato altrove nel taccuino.',
					span: { start: 20, end: 56 }
				}
			],
			links: [{ fromLocalId: 'e1', toLocalId: 'e2', span: { start: 0, end: 40 } }]
		};

		const { result, proposals } = await runImport(db, [script], 'obsidian');
		expect(proposals.filter((p) => p.kind === 'relation')).toHaveLength(0);
		const [outcome] = result.documents;
		expect(outcome?.droppedRelations).toEqual({
			total: 1,
			bothEndsProposed: 0,
			oneEndProposed: 0,
			noEndProposed: 1,
			selfLoop: 0,
			unworded: 0,
			deferred: 0
		});
	});

	/** A page about `first`, stating `links` between the Docks (e1) and the Harbour (e2). */
	function page(id: string, links: Link[], type = 'place'): Script {
		return {
			entities: HARBOUR.entities.map((e) => ({ ...e, type })),
			page: { id, sourcePath: `Alba Grigia/${id}.htm`, text: HARBOUR.page.text },
			links
		};
	}
	const span = { start: 0, end: 40 };

	it('files one card for a link three documents state (LOR-1965)', async () => {
		const { proposals, universeId } = await runImport(db, [
			page('doc-1', [{ fromLocalId: 'e1', toLocalId: 'e2', span }]),
			page('doc-2', [{ fromLocalId: 'e1', toLocalId: 'e2', span }]),
			page('doc-3', [{ fromLocalId: 'e1', toLocalId: 'e2', span, label: 'is part of' }])
		]);

		const links = proposals.filter((p) => p.kind === 'relation');
		expect(links).toHaveLength(1);
		expect(
			(objectField(links[0]!.evidence, 'alsoIn') as unknown[]).map((e) =>
				stringField(e, 'documentId')
			),
			'the later documents are evidence of the first card'
		).toEqual(['doc-2', 'doc-3']);

		for (const card of [...proposals.filter((p) => p.kind === 'create'), links[0]!]) {
			await acceptProposal(db, { proposalId: card.id });
		}
		expect(await db.select().from(claim).where(eq(claim.universeId, universeId))).toHaveLength(1);
	});

	it('files one card for a symmetric link stated from both ends', async () => {
		const allies = { label: 'ally of', inverseLabel: 'ally of' };
		const { proposals } = await runImport(db, [
			page('doc-1', [{ fromLocalId: 'e1', toLocalId: 'e2', span, ...allies }], 'faction'),
			page('doc-2', [{ fromLocalId: 'e2', toLocalId: 'e1', span, ...allies }], 'faction')
		]);
		expect(proposals.filter((p) => p.kind === 'relation')).toHaveLength(1);
	});

	it('asks one question for a new link told from both ends, and every card can be accepted', async () => {
		const { proposals, universeId, jobId } = await runImport(db, [
			page('doc-1', [
				{ fromLocalId: 'e1', toLocalId: 'e2', span, label: 'feeds', inverseLabel: 'fed by' }
			]),
			page('doc-2', [
				{ fromLocalId: 'e2', toLocalId: 'e1', span, label: 'fed by', inverseLabel: 'feeds' }
			])
		]);

		const questions = proposals.filter((p) => p.kind === 'relation_type_new');
		expect(questions).toHaveLength(1);
		// The report counts the question too, as the queue does (LOR-2171).
		expect((await getImportJob(db, jobId)).proposalsEmitted).toBe(proposals.length);
		for (const card of proposals.filter((p) => p.kind === 'create')) {
			await acceptProposal(db, { proposalId: card.id });
		}
		const { unblockedProposalIds } = await acceptRelationTypeProposal(db, {
			proposalId: questions[0]!.id
		});
		expect(unblockedProposalIds).toHaveLength(1);
		await acceptProposal(db, { proposalId: unblockedProposalIds[0]! });
		expect(await db.select().from(claim).where(eq(claim.universeId, universeId))).toHaveLength(1);
	});

	it('asks once for a tie named from either end, whatever its gender, and offers it on', async () => {
		const offered: string[] = [];
		const { proposals } = await runImport(
			db,
			[
				page('doc-1', [
					{
						fromLocalId: 'e1',
						toLocalId: 'e2',
						span,
						label: 'guardiana di',
						inverseLabel: 'ha come guardiana'
					}
				]),
				page('doc-2', [
					{
						fromLocalId: 'e2',
						toLocalId: 'e1',
						span,
						label: 'ha come guardiano',
						inverseLabel: 'custodisce'
					}
				])
			],
			'onenote',
			offered
		);

		const questions = proposals.filter((p) => p.kind === 'relation_type_new');
		expect(questions).toHaveLength(1);
		expect(importRationaleOf(questions[0]!.evidence, 'it')).toContain('"guardiana di"');
		expect(importRationaleOf(questions[0]!.evidence, 'it')).toMatch(/proposto come nuovo/);
		// The second document is offered what the first one named.
		expect(offered[0]).not.toContain('guardiana di / ha come guardiana');
		expect(offered.some((said) => said.includes('guardiana di / ha come guardiana'))).toBe(true);
	});

	it('quotes a link whole where the span the model gave cuts into it', async () => {
		const text = 'Il molo sta sotto [[Il Faro Cieco|Faro Cieco]]. Lo guarda il porto.';
		const at = (words: string) => text.indexOf(words);
		const { proposals } = await runImport(db, [
			{
				page: { ...HARBOUR.page, text },
				entities: HARBOUR.entities.map((entity) => ({ ...entity, span: { start: 0, end: 20 } })),
				links: [
					{ fromLocalId: 'e1', toLocalId: 'e2', span: { start: at('Cieco]]'), end: text.length } }
				]
			}
		]);

		const link = proposals.find((p) => p.kind === 'relation')!;
		expect(stringField(link.evidence, 'quote')).toBe(text.slice(at('[[')));
	});

	it('widens the type that already has the label, so that what waited on it can be accepted', async () => {
		const { proposals, universeId } = await runImport(db, [
			page('doc-1', [{ fromLocalId: 'e1', toLocalId: 'e2', span }], 'character')
		]);
		const question = proposals.find((p) => p.kind === 'relation_type_new')!;
		// The same words became a type, narrower, while this question waited.
		await db.insert(relationType).values({
			universeId,
			label: stringField(question.patch, 'label')!,
			inverseLabel: stringField(question.patch, 'inverseLabel')!,
			cardinality: 'many_to_one',
			allowedFrom: ['place'],
			allowedTo: ['place']
		});
		for (const card of proposals.filter((p) => p.kind === 'create')) {
			await acceptProposal(db, { proposalId: card.id });
		}
		const { unblockedProposalIds } = await acceptRelationTypeProposal(db, {
			proposalId: question.id
		});
		await acceptProposal(db, { proposalId: unblockedProposalIds[0]! });
		expect(await db.select().from(claim).where(eq(claim.universeId, universeId))).toHaveLength(1);
	});

	it('cuts the reading\u2019s own ties before the world\u2019s, where the list is full', async () => {
		const offered: string[] = [];
		const own = Array.from({ length: 40 }, (_, at) => `accepted tie ${at}`);
		await runImport(
			db,
			[
				page('doc-1', [{ fromLocalId: 'e1', toLocalId: 'e2', span, label: 'guardiana di' }]),
				page('doc-2', [])
			],
			'onenote',
			offered,
			(universeId) =>
				db.insert(relationType).values(
					own.map((label) => ({
						universeId,
						label,
						inverseLabel: `${label} back`,
						cardinality: 'many_to_many' as const,
						allowedFrom: ['place'],
						allowedTo: ['place']
					}))
				)
		);

		const last = offered.findLast((said) => said !== '')!;
		expect(own.filter((label) => !last.includes(`- ${label} /`))).toEqual([]);
		expect(last).not.toContain('guardiana di / contains');
	});
});

describe('a place inside a place, and a tie of prepositions alone (LOR-2188)', () => {
	let db: Db;

	beforeAll(() => {
		db = openTestDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('proposes `part of` cards and asks about no link type', async () => {
		const text = 'The Gilded Rat is in the Docks, under the Harbour, where Mara is.';
		const span = { start: 0, end: text.length };
		const place = (localId: string, name: string) => ({
			localId,
			type: 'place',
			name,
			summary: text,
			span
		});
		const { proposals } = await runImport(db, [
			{
				page: { id: 'doc-1', sourcePath: 'Alba Grigia/Rat.htm', text },
				entities: [
					place('e1', 'Gilded Rat'),
					place('e2', 'Docks'),
					place('e3', 'Harbour'),
					{ ...place('e4', 'Mara'), type: 'character' }
				],
				links: [
					{ fromLocalId: 'e1', toLocalId: 'e2', span, label: 'si trova in' },
					{ fromLocalId: 'e3', toLocalId: 'e2', span, label: 'contains', inverseLabel: 'al' },
					{ fromLocalId: 'e1', toLocalId: 'e3', span, label: 'sotto il', inverseLabel: 'sopra' },
					{ fromLocalId: 'e4', toLocalId: 'e3', span, label: 'al', inverseLabel: 'ha' }
				]
			}
		]);

		expect(proposals.filter((p) => p.kind.startsWith('relation_type'))).toEqual([]);
		const [partOf] = await db.select().from(relationType).where(eq(relationType.key, 'part_of'));
		const ids = new Map(
			proposals
				.filter((p) => p.kind === 'create')
				.map((p) => [stringField(p.patch, 'name'), p.id] as const)
		);
		const cards = proposals
			.filter((p) => p.kind === 'relation')
			.map((p) => [p.relationTypeId, p.targetEntityProposalId, p.relatedEntityProposalId]);
		expect(cards).toHaveLength(3);
		const [locatedIn] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'located_in'));
		expect(cards).toContainEqual([locatedIn!.id, ids.get('Mara'), ids.get('Harbour')]);
		expect(cards).toContainEqual([partOf!.id, ids.get('Gilded Rat'), ids.get('Docks')]);
		// "Harbour contains Docks": the Docks are the part.
		expect(cards).toContainEqual([partOf!.id, ids.get('Docks'), ids.get('Harbour')]);
	});

	it('keeps on the list of what was left out the words of a tie it dropped', async () => {
		const known = 'The Docks are a district.';
		const lost = 'Every midnight smugglers gather al the Lantern.';
		const text = `${known} ${lost}`;
		const span = { start: 0, end: known.length };
		const place = (localId: string, name: string) => ({
			localId,
			type: 'place',
			name,
			summary: known,
			span
		});
		const { result, jobId } = await runImport(
			db,
			[
				{
					page: { id: 'doc-1', sourcePath: 'Alba Grigia/Docks.htm', text },
					entities: [place('e1', 'Docks'), place('e2', 'Lantern')],
					links: [
						{
							fromLocalId: 'e1',
							toLocalId: 'e2',
							span: { start: known.length + 1, end: text.length },
							label: 'al',
							inverseLabel: 'ha'
						}
					]
				}
			],
			'onenote',
			[],
			// The entry the second name folds onto is a character, whatever the page says.
			(universeId) =>
				db.insert(entity).values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Lantern',
					slug: 'lantern',
					aliases: [],
					body: 'A lamplighter.'
				})
		);

		expect(result.documents[0]!.droppedRelations.unworded).toBe(1);
		const job = await getImportJob(db, jobId);
		expect(importJobLeftPassages(job.checkpoint).flatMap((page) => page.passages)).toContainEqual({
			text: lost
		});
	});
});
