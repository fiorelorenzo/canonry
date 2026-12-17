/**
 * LOR-1232 (B52, B53): an alias carries its language, and the import resolver and the re-import
 * use that. Two real jobs against a real Postgres and the real `GatewayDriver`, a scripted model
 * and a scorer that answers 0.1 to everything, so the only thing that can settle a sighting here
 * is the deterministic identity rung.
 *
 * - An Italian document that names "Il Ratto Dorato" finds the inn whose Italian alias that is,
 *   and proposes an update that keeps the inn's own name and every alias it has.
 * - The same document finds nothing when that alias is untagged, tagged with another language, or
 *   when the document's language is not known: the direction that costs a question.
 * - A file exported by Canonry brings its aliases' languages back from its own frontmatter.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel } from 'ai';
import { closeDb, eq, type Db } from '@canonry/db';
import {
	entity,
	operationPrice,
	proposal as proposalTable,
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
import { admitAndCreateImportJob, ImportJobRunner } from './job-runner.js';
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';
import type { SimilarityFn } from './matching.js';
import type { Embedder } from '@canonry/copilot';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';

// This file drops and creates nothing, for the reason job-runner-guards.test.ts states:
// `test-global-setup.ts` owns the one database, and a second dropper inside a test file is
// the collision AGENTS.md describes. Every fixture below gets its own universe and its own
// document paths, so a shared database is all it needs. The paths matter as much as the
// universe: `entity_source_ref_external_key` is unique on `(source_system, external_id)`
// across the whole table, so two tests sharing a path would fight over one row.

const stubEmbedRelationLabel: Embedder = async (texts) => texts.map(() => [0, 0, 0]);
const IDENTITY_GATEWAY: GatewayWrapper = (model) => model;
const TEST_PARAMS = { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 };

/** Nothing here reaches the scorer: every case resolves (or fails to resolve) on a
 * deterministic identity collision, which is SPEC.md §6.4's free rung and needs no
 * embedding. A similarity that answers 0.1 to everything makes that explicit rather than
 * leaving a real embedder wired to a test that never wants one. */
const noSemanticMatch: SimilarityFn = () => 0.1;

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

interface ScriptedCall {
	name: string;
	/** A string is passed to the SDK verbatim, which is how a call that cannot parse against
	 * its tool's schema is scripted (a real one is a response truncated by the output limit). */
	input: unknown;
}

/**
 * A model whose steps cycle: call N answers with step `N % steps.length`. Cycling is what
 * makes a second job over the same document a faithful second pass rather than a script
 * that ran out, and it is only correct because every pass over one document runs the
 * identical step sequence.
 */
function cyclingModel(steps: ScriptedCall[]): MockLanguageModelV4 {
	let index = 0;
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async () => {
			const call = steps[index % steps.length];
			index += 1;
			if (!call) throw new Error('cyclingModel: empty step script');
			return {
				content: [
					{
						type: 'tool-call' as const,
						toolCallId: `c${index}`,
						toolName: call.name,
						input: typeof call.input === 'string' ? call.input : JSON.stringify(call.input)
					}
				],
				finishReason: { unified: 'tool-calls' as const, raw: undefined },
				usage: usage(10, 5),
				warnings: []
			};
		}
	});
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

function read(path: string): ScriptedCall {
	return { name: 'source_read', input: { path } };
}

function propose(payload: {
	localId: string;
	type: string;
	name: string;
	summary: string;
	span: { start: number; end: number };
}): ScriptedCall {
	return {
		name: 'entity_propose',
		input: {
			localId: payload.localId,
			type: payload.type,
			name: payload.name,
			aliases: [],
			summary: payload.summary,
			sourceRef: { documentId: 'doc-1' },
			evidenceSpan: payload.span,
			images: []
		}
	};
}

function finish(outcome: 'completed' | 'skipped'): ScriptedCall {
	return { name: 'job_finish', input: { outcome, summary: '' } };
}

const ITALIAN_NOTE = `# Il Ratto Dorato

La locanda piu frequentata del porto, gestita da Mirella Fenn da undici anni. Ogni sera i marinai si siedono al bancone e raccontano le voci che hanno sentito lungo i moli, e nessuno di loro dice mai quello che pensa davvero.
`;

const ENGLISH_NOTE = `---
name: "The Quiet Lantern"
aliases: ["La Lanterna Silenziosa", "the Lantern"]
alias_languages: {"La Lanterna Silenziosa":"it","The Lantern":"en"}
---

# The Quiet Lantern

The oldest lamp on the harbour wall, lit by the watch every evening and never once let to burn out in the memory of the town.
`;

interface Aliased {
	text: string;
	language: string | null;
}

describe('LOR-1232: aliases with a language in the import', () => {
	let db: Db;

	beforeAll(() => {
		db = openTestDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function importOne(input: {
		seeded: Aliased[] | null;
		sourcePath: string;
		text: string;
		propose: { name: string; aliases: string[]; summary: string; type: 'place' };
	}) {
		await db
			.insert(operationPrice)
			.values({
				operation: 'import.document',
				label: 'Import extraction per document',
				credits: 1,
				kind: 'import'
			})
			.onConflictDoNothing({ target: operationPrice.operation });
		const userId = `i1232-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({
			id: userId,
			name: 'Valdoria GM',
			email: `${userId}@canonry.invalid`,
			emailVerified: true
		});
		const [u] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Valdoria Reach',
				slug: `valdoria-reach-${randomUUID().slice(0, 8)}`,
				kind: 'homebrew'
			})
			.returning();
		if (!u) throw new Error('fixture setup failed');
		let inn: { id: string } | undefined;
		if (input.seeded) {
			[inn] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID.place,
					name: 'The Gilded Rat',
					slug: 'the-gilded-rat',
					aliases: input.seeded,
					body: 'The busiest tavern in Port Verity, run by Mirella Fenn for eleven years.'
				})
				.returning({ id: entity.id });
		}

		const playbook = await loadBuiltinPlaybook('obsidian');
		const documents = [{ id: 'doc-1', sourcePath: input.sourcePath }];
		const model = cyclingModel([
			read(input.sourcePath),
			{
				name: 'entity_propose',
				input: {
					localId: 'place-1',
					type: input.propose.type,
					name: input.propose.name,
					aliases: input.propose.aliases,
					summary: input.propose.summary,
					sourceRef: { documentId: 'doc-1' },
					evidenceSpan: { start: 0, end: Math.min(120, input.text.length) },
					images: []
				}
			},
			finish('completed')
		]);
		const driver = new GatewayDriver({
			gateway: IDENTITY_GATEWAY,
			models: fixedModelSelector(model)
		});
		const admission = await admitAndCreateImportJob(db, {
			universeId: u.id,
			createdBy: userId,
			sourceType: 'obsidian',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: `/tmp/${input.sourcePath}.zip`,
			artefactBytes: 1024,
			artefactSha256: createHash('sha256').update(input.text).digest('hex'),
			documentCount: 1,
			budgetCredits: 1000,
			estimate: { documentCount: 1, estimatedMinutes: 1, estimatedCredits: 10 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		expect(admission.admitted).toBe(true);
		await new ImportJobRunner().run({
			db,
			driver,
			dbJobId: admission.jobId,
			universeId: u.id,
			sourceSystem: 'obsidian',
			userId,
			playbook,
			documents,
			sources: new InMemorySourceReader({ files: { [input.sourcePath]: input.text } }),
			images: new InMemoryImageStore(),
			budget: { maxCredits: 1000 },
			similarity: noSemanticMatch,
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
			embedRelationLabel: stubEmbedRelationLabel,
			timeoutMs: 60_000
		});
		const proposals = await db
			.select({
				kind: proposalTable.kind,
				targetEntityId: proposalTable.targetEntityId,
				patch: proposalTable.patch
			})
			.from(proposalTable)
			.where(eq(proposalTable.universeId, u.id));
		return { proposals, inn };
	}

	const italianSighting = {
		name: 'Il Ratto Dorato',
		aliases: [],
		summary: 'La locanda piu frequentata del porto, gestita da Mirella Fenn da undici anni.',
		type: 'place' as const
	};

	it('settles an Italian sighting on the inn whose Italian alias it is, keeping the inn name and its aliases', async () => {
		const { proposals, inn } = await importOne({
			seeded: [
				{ text: 'Gilded Rat Tavern', language: 'en' },
				{ text: 'Il Ratto Dorato', language: 'it' }
			],
			sourcePath: `vault-${randomUUID().slice(0, 8)}/Luoghi/Il Ratto Dorato.md`,
			text: ITALIAN_NOTE,
			propose: italianSighting
		});

		expect(proposals).toHaveLength(1);
		expect(proposals[0]).toMatchObject({ kind: 'update', targetEntityId: inn!.id });
		// Not renamed to its Italian alias, and no alias lost to a document that mentions none.
		expect(proposals[0]!.patch).toMatchObject({
			name: 'The Gilded Rat',
			aliases: ['Gilded Rat Tavern', 'Il Ratto Dorato']
		});
	});

	it.each([
		['an alias nobody has tagged', [{ text: 'Il Ratto Dorato', language: null }]],
		['an alias tagged with another language', [{ text: 'Il Ratto Dorato', language: 'en' }]]
	])(
		'does not settle it on %s: that is a new entry for the GM to merge or keep',
		async (_label, seeded) => {
			const { proposals } = await importOne({
				seeded,
				sourcePath: `vault-${randomUUID().slice(0, 8)}/Luoghi/Il Ratto Dorato.md`,
				text: ITALIAN_NOTE,
				propose: italianSighting
			});

			expect(proposals).toHaveLength(1);
			expect(proposals[0]).toMatchObject({ kind: 'create', targetEntityId: null });
			expect(proposals[0]!.patch).toMatchObject({ name: 'Il Ratto Dorato' });
		}
	);

	it('does not settle an English document on an Italian alias, even for the same text', async () => {
		const { proposals } = await importOne({
			seeded: [{ text: 'Il Ratto Dorato', language: 'it' }],
			sourcePath: `vault-${randomUUID().slice(0, 8)}/Places/Il Ratto Dorato.md`,
			text: `# Il Ratto Dorato\n\nThe busiest tavern in Port Verity, run by Mirella Fenn for the last eleven years, and the place where every sailor in the harbour goes to listen for rumours.\n`,
			propose: { ...italianSighting, summary: 'The busiest tavern in Port Verity.' }
		});
		expect(proposals).toHaveLength(1);
		expect(proposals[0]).toMatchObject({ kind: 'create' });
	});

	it('brings the languages of a Canonry export back from its frontmatter, tagging only what it tags', async () => {
		const { proposals } = await importOne({
			seeded: null,
			sourcePath: `vault-${randomUUID().slice(0, 8)}/the-quiet-lantern.md`,
			text: ENGLISH_NOTE,
			propose: {
				name: 'The Quiet Lantern',
				aliases: ['La Lanterna Silenziosa', 'the Lantern', 'the Lamp'],
				summary: 'The oldest lamp on the harbour wall, lit by the watch every evening.',
				type: 'place'
			}
		});

		expect(proposals).toHaveLength(1);
		expect(proposals[0]!.patch).toMatchObject({
			aliases: [
				{ text: 'La Lanterna Silenziosa', language: 'it' },
				{ text: 'the Lantern', language: 'en' },
				'the Lamp'
			]
		});
	});
});
