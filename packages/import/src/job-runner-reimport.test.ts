/**
 * LOR-2004: a later export follows a page by the source's own id, marks what is gone, and a page
 * that only mentions an entry says nothing new of it.
 *
 * The scorer finds nothing alike, so no embedding is wanted or paid for. The database is the
 * shared one `test-global-setup.ts` owns; every test has its own world.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { strToU8, zipSync } from 'fflate';
import {
	and,
	closeDb,
	eq,
	isNotNull,
	acceptProposal,
	rejectProposal,
	sql,
	undoAcceptedProposal,
	type Db
} from '@canonry/db';
import {
	claim,
	entity,
	entitySourceRef,
	importJob,
	operationPrice,
	proposal as proposalTable,
	proposalPlan,
	universe,
	user,
	SHIPPED_ENTITY_KIND_ID
} from '@canonry/db/schema';
import { importRationaleOf, type Embedder } from '@canonry/copilot';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';
import { GatewayDriver, type ImportModel } from './gateway-driver.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { ArchiveSourceReader } from './archive.js';
import { documentsForPlaybook } from './documents.js';
import { readingOnly } from './test-driver.js';
import { InMemoryImageStore } from './images.js';
import { acceptImportProposal, admitAndCreateImportJob, ImportJobRunner } from './job-runner.js';
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';

const embed: Embedder = async (texts) => texts.map(() => [0, 0, 0]);

interface Page {
	path: string;
	text: string;
	entries: { name: string; summary: string; type?: string; aliases?: string[] }[];
	/** Ties between the entries, by their place in `entries`. */
	ties?: { from: number; to: number; label: string }[];
	/** The model fails on this page. */
	fails?: true;
}

/** A model that reads each page, proposes what it names and finishes. */
/** Says nothing a page holds is new, unless `everySentence`. */
function scripted(pages: Page[], everySentence = false) {
	const steps = pages.flatMap((page, at) => [
		{ name: 'source_read', input: { path: page.path } },
		...page.entries.map((entry, index) => ({
			name: 'entity_propose',
			input: {
				localId: `e${index}`,
				type: entry.type ?? 'place',
				name: entry.name,
				aliases: entry.aliases ?? [],
				summary: entry.summary,
				sourceRef: { documentId: `doc-${at + 1}` },
				evidenceSpan: { start: 0, end: 20 },
				images: []
			}
		})),
		...(page.ties ?? []).map((tie) => ({
			name: 'relation_propose',
			input: {
				fromLocalId: `e${tie.from}`,
				toLocalId: `e${tie.to}`,
				label: tie.label,
				inverseLabel: `has ${tie.label}`,
				cardinality: 'many_to_many',
				sourceRef: { documentId: `doc-${at + 1}` },
				evidenceSpan: { start: 0, end: 20 }
			}
		})),
		{ name: 'job_finish', input: { outcome: 'completed', summary: '' } }
	]);
	let index = 0;
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async ({ prompt, responseFormat }) => {
			if (responseFormat?.type === 'json') {
				const asked = prompt
					.flatMap((message) =>
						message.role === 'user'
							? message.content.flatMap((part) => (part.type === 'text' ? [part.text] : []))
							: []
					)
					.join('\n');
				const entries = everySentence
					? [...asked.matchAll(/^ENTRY (\d+):[\s\S]*?^CANDIDATES: (.*)$/gm)].map(
							([, entry, list]) => ({
								entry: Number(entry),
								sentences: list!.split(', ').map(Number)
							})
						)
					: [];
				return {
					content: [{ type: 'text' as const, text: JSON.stringify({ entries }) }],
					finishReason: { unified: 'stop' as const, raw: undefined },
					usage: {
						inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
						outputTokens: { total: 5, text: 5, reasoning: undefined }
					},
					warnings: []
				};
			}
			if (pages.some((page) => page.fails)) throw new Error('the model is down');
			const call = steps[index++]!;
			return {
				content: [
					{
						type: 'tool-call' as const,
						toolCallId: `c${index}`,
						toolName: call.name,
						input: JSON.stringify(call.input)
					}
				],
				finishReason: { unified: 'tool-calls' as const, raw: undefined },
				usage: {
					inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 5, text: 5, reasoning: undefined }
				},
				warnings: []
			};
		}
	});
}

const article = (id: string, title: string, content: string) =>
	JSON.stringify({ id, title, template: 'settlement', content });

describe('LOR-2004: a later export of the same world', () => {
	let db: Db;

	beforeAll(async () => {
		db = openTestDb();
		await db
			.insert(operationPrice)
			.values({
				operation: 'import.document',
				label: 'Import extraction per document',
				credits: 1,
				kind: 'import'
			})
			.onConflictDoNothing({ target: operationPrice.operation });
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function world() {
		const userId = `i2004-${randomUUID().slice(0, 8)}`;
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
				slug: `valdoria-${randomUUID().slice(0, 8)}`,
				kind: 'homebrew'
			})
			.returning();
		return { universeId: u!.id, userId };
	}

	/** Imports an export holding `files`; the model reads the pages of `pages` in order. */
	async function importExport(
		at: { universeId: string; userId: string },
		playbookId: 'obsidian' | 'world-anvil',
		pages: Page[],
		accept = true,
		/** Awaited between reading the world and writing what was read of it. */
		beforeWrite?: () => Promise<void>,
		/** The model finds every sentence of a page new. */
		everySentence = false
	) {
		const playbook = await loadBuiltinPlaybook(playbookId);
		const reader = ArchiveSourceReader.open(
			zipSync(Object.fromEntries(pages.map((page) => [page.path, strToU8(page.text)])))
		);
		const documents = await documentsForPlaybook(playbookId, reader);
		const inOrder = documents.map((doc) => pages.find((page) => page.path === doc.sourcePath)!);
		const model: ImportModel = {
			languageModel: scripted(inOrder, everySentence),
			provider: 'test',
			modelId: 'test-cheap',
			params: { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 }
		};
		const admission = await admitAndCreateImportJob(db, {
			universeId: at.universeId,
			createdBy: at.userId,
			sourceType: playbookId,
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: '/tmp/export.zip',
			artefactBytes: 1024,
			artefactSha256: createHash('sha256').update(JSON.stringify(pages)).digest('hex'),
			documentCount: documents.length,
			budgetCredits: 1000,
			estimate: { documentCount: documents.length, estimatedMinutes: 1, estimatedCredits: 10 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		const result = await new ImportJobRunner().run({
			db,
			driver: readingOnly(
				new GatewayDriver({
					parallel: 1,
					gateway: (inner) => inner,
					models: { resolve: async () => model }
				})
			),
			dbJobId: admission.jobId,
			universeId: at.universeId,
			sourceSystem: playbookId,
			userId: at.userId,
			playbook,
			documents,
			sources: reader,
			images: new InMemoryImageStore(),
			budget: { maxCredits: 1000 },
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
			similarity: beforeWrite
				? async () => {
						await beforeWrite();
						return 0.1;
					}
				: () => 0.1,
			embedRelationLabel: embed,
			timeoutMs: 60_000
		});
		const proposals = await db
			.select({
				id: proposalTable.id,
				kind: proposalTable.kind,
				patch: proposalTable.patch,
				evidence: proposalTable.evidence
			})
			.from(proposalTable)
			.innerJoin(proposalPlan, eq(proposalPlan.id, proposalTable.planId))
			.where(eq(proposalPlan.importJobId, admission.jobId))
			.orderBy(proposalTable.rank);
		const [job] = await db.select().from(importJob).where(eq(importJob.id, admission.jobId));
		if (accept) {
			for (const row of proposals) {
				const evidence = row.evidence as {
					sourceRef: { path: string; externalId?: string };
					contentHash: string;
				};
				await acceptImportProposal(db, {
					proposalId: row.id,
					sourceSystem: playbookId,
					externalId: evidence.sourceRef.externalId ?? evidence.sourceRef.path,
					sourceUrl: null,
					contentHash: evidence.contentHash,
					importJobId: job!.id
				});
			}
		}
		return { result, proposals, jobId: job!.id };
	}

	const refsOf = (universeId: string) =>
		db
			.select({
				key: entitySourceRef.externalId,
				missing: entitySourceRef.missingInSource,
				name: entity.name
			})
			.from(entitySourceRef)
			.innerJoin(entity, eq(entity.id, entitySourceRef.entityId))
			.where(eq(entitySourceRef.universeId, universeId))
			.orderBy(entity.name);

	const rat: Page = {
		path: 'json/the-gilded-rat.json',
		text: article('a1', 'The Gilded Rat', 'An inn by the harbour, kept by Mother Sennah.'),
		entries: [{ name: 'The Gilded Rat', summary: 'An inn by the harbour.' }]
	};
	const wharf: Page = {
		path: 'json/the-old-wharf.json',
		text: article('a2', 'The Old Wharf', 'A wharf of black planks in the harbour.'),
		entries: [{ name: 'The Old Wharf', summary: 'A wharf of black planks.' }]
	};

	it('follows a renamed article by its id, and marks the one that is gone', async () => {
		const at = await world();
		const stair: Page = {
			path: 'json/the-salt-stair.json',
			text: article('a3', 'The Salt Stair', 'A stair of salt stone by the harbour.'),
			entries: [{ name: 'The Salt Stair', summary: 'A stair of salt stone.' }]
		};
		const aliased = [{ ...rat.entries[0]!, aliases: ['The Cellar'] }];
		await importExport(at, 'world-anvil', [{ ...rat, entries: aliased }, wharf, stair]);
		const before = new Set((await refsOf(at.universeId)).map((ref) => ref.name));
		expect([...before]).toEqual(['The Gilded Rat', 'The Old Wharf', 'The Salt Stair']);

		const renamed: Page = {
			path: 'json/il-ratto-dorato.json',
			text: article('a1', 'Il Ratto Dorato', 'An inn by the harbour, kept by Mother Sennah.'),
			// Another name the entry goes by, sighted beside it: the page is still the entry's own.
			entries: [
				{ name: 'Il Ratto Dorato', summary: 'An inn by the harbour.' },
				{ name: 'The Cellar', summary: 'A cellar kept by Mother Sennah.' }
			]
		};
		// Read first, a page that writes the new title proposes no second entry under it.
		const mention: Page = {
			path: 'json/a-wharf.json',
			text: article('a2', 'The Old Wharf', 'A wharf of black planks, below Il Ratto Dorato.'),
			entries: [
				{ name: 'The Old Wharf', summary: 'A wharf of black planks.' },
				{ name: 'Il Ratto Dorato', summary: 'An inn above the wharf.' }
			]
		};
		const { proposals } = await importExport(at, 'world-anvil', [mention, renamed], false);

		expect(proposals.filter((row) => row.kind === 'update')).toMatchObject([
			{ patch: { beforeName: 'The Gilded Rat', name: 'Il Ratto Dorato' } }
		]);
		expect(
			proposals
				.filter((row) => row.kind === 'create')
				.map((row) => (row.patch as { name: string }).name)
		).not.toContain('Il Ratto Dorato');
		expect(await refsOf(at.universeId)).toEqual([
			{ key: 'article:a1', missing: false, name: 'The Gilded Rat' },
			{ key: 'article:a2', missing: false, name: 'The Old Wharf' },
			{ key: 'article:a3', missing: true, name: 'The Salt Stair' }
		]);
	});

	it('moves a record kept by path to the id, and proposes nothing over an unchanged export', async () => {
		const at = await world();
		await importExport(at, 'world-anvil', [rat]);
		await db
			.update(entitySourceRef)
			.set({ externalId: rat.path })
			.where(eq(entitySourceRef.universeId, at.universeId));

		const { result, proposals } = await importExport(at, 'world-anvil', [rat], false);

		expect(result.documents.map((doc) => doc.status)).toEqual(['skipped_unchanged']);
		expect(proposals).toEqual([]);
		expect(await refsOf(at.universeId)).toEqual([
			{ key: 'article:a1', missing: false, name: 'The Gilded Rat' }
		]);
	});

	const note = (
		name: string,
		text: string,
		entries: Page['entries'] = [{ name, summary: text }]
	): Page => ({ path: `vault/${name}.md`, text, entries });

	const handMade = async (at: { universeId: string }, name: string, body: string) => {
		await db.insert(entity).values({
			universeId: at.universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			name,
			slug: name.toLowerCase().replaceAll(' ', '-'),
			body
		});
	};

	const inn = 'An inn by the harbour.';
	const fire = 'An inn by the harbour. Mother Sennah died in the fire that took its roof.';

	it('takes an entry’s text from its own page and none from a page that mentions it', async () => {
		const at = await world();
		await handMade(at, 'The Gilded Rat', inn);
		const session = note('Session 12', fire, [
			{ name: 'Session 12', summary: 'The night of the fire by the harbour.' },
			// Spelled its own way, with a name of its own: a mention renames and aliases nothing.
			{ name: 'the gilded rat', summary: fire, aliases: ['The Burnt Rat'] }
		]);
		const own = note('The Gilded Rat', 'An inn by the harbour with a new slate roof.');

		const { proposals } = await importExport(at, 'obsidian', [own, session], false);

		expect(proposals.filter((row) => row.kind === 'update')).toMatchObject([
			{ patch: { after: own.text, beforeName: 'The Gilded Rat', aliases: [] } }
		]);
		expect(proposals.map((row) => (row.patch as { name: string }).name).sort()).toEqual([
			'Session 12',
			'The Gilded Rat'
		]);
	});

	it('proposes what a session note says of an entry with no page, in a world filled by hand', async () => {
		const at = await world();
		await handMade(at, 'The Gilded Rat', inn);
		const { proposals } = await importExport(
			at,
			'obsidian',
			[
				note('Session 12', fire, [
					{ name: 'Session 12', summary: 'The night of the fire by the harbour.' },
					{ name: 'The Gilded Rat', summary: fire }
				])
			],
			false
		);

		expect(proposals.filter((row) => row.kind === 'update')).toMatchObject([
			{ patch: { name: 'The Gilded Rat', after: fire } }
		]);
	});

	it('proposes it on a later export too, for an entry only mentions ever made', async () => {
		const at = await world();
		const wharfNote = note('The Old Wharf', `A wharf of black planks, below The Gilded Rat.`, [
			{ name: 'The Old Wharf', summary: 'A wharf of black planks.' },
			{ name: 'The Gilded Rat', summary: inn }
		]);
		await importExport(at, 'obsidian', [wharfNote]);

		const session = note('Session 12', fire, [
			{ name: 'Session 12', summary: 'The night of the fire by the harbour.' },
			{ name: 'The Gilded Rat', summary: fire }
		]);
		const { proposals } = await importExport(at, 'obsidian', [wharfNote, session], false);

		expect(proposals.filter((row) => row.kind === 'update')).toMatchObject([
			{ patch: { name: 'The Gilded Rat', after: fire } }
		]);
	});

	it('follows a rename for a world imported before the pages had ids', async () => {
		const at = await world();
		const first = await importExport(at, 'world-anvil', [rat]);
		// As that import left it: the record and the card know the page by its path alone.
		await db
			.update(entitySourceRef)
			.set({ externalId: rat.path })
			.where(eq(entitySourceRef.universeId, at.universeId));
		for (const { id, evidence } of first.proposals) {
			const { sourceRef, ...rest } = evidence as { sourceRef: { externalId?: string } };
			const { externalId: _, ...byPath } = sourceRef;
			await db
				.update(proposalTable)
				.set({ evidence: { ...rest, sourceRef: byPath } })
				.where(eq(proposalTable.id, id));
		}

		const renamed: Page = {
			path: rat.path,
			text: article('a1', 'Il Ratto Dorato', 'An inn by the harbour, kept by Mother Sennah.'),
			entries: [{ name: 'Il Ratto Dorato', summary: inn }]
		};
		const mention: Page = {
			path: 'json/a-wharf.json',
			text: article('a2', 'The Old Wharf', 'A wharf of black planks, below Il Ratto Dorato.'),
			entries: [
				{ name: 'The Old Wharf', summary: 'A wharf of black planks.' },
				{ name: 'Il Ratto Dorato', summary: 'An inn above the wharf.' }
			]
		};
		const { proposals } = await importExport(at, 'world-anvil', [mention, renamed], false);

		expect(proposals.map((row) => [row.kind, (row.patch as { name: string }).name]).sort()).toEqual(
			[
				['create', 'The Old Wharf'],
				['update', 'Il Ratto Dorato']
			]
		);
	});

	const keysOf = async (universeId: string) =>
		(await refsOf(universeId)).map((ref) => [ref.key, ref.missing]).sort();
	const byPath = async (universeId: string, pages: Page[]) => {
		const refs = await db
			.select({ id: entitySourceRef.id, key: entitySourceRef.externalId })
			.from(entitySourceRef)
			.where(eq(entitySourceRef.universeId, universeId));
		for (const ref of refs) {
			const page = pages.find(
				(one) => `article:${(JSON.parse(one.text) as { id: string }).id}` === ref.key
			)!;
			await db
				.update(entitySourceRef)
				.set({ externalId: page.path })
				.where(eq(entitySourceRef.id, ref.id));
		}
	};

	it('leaves records by path where two pages of one title could each be theirs', async () => {
		const at = await world();
		const gate = (path: string, id: string, name: string): Page => ({
			path,
			text: article(id, 'The Gate', `${name} stands by the harbour.`),
			entries: [{ name, summary: `${name} stands by the harbour.` }]
		});
		const pages = [
			gate('json/gate.json', 'g1', 'The North Gate'),
			gate('json/gate (2).json', 'g2', 'The South Gate')
		];
		await importExport(at, 'world-anvil', pages);
		await byPath(at.universeId, pages);

		await importExport(at, 'world-anvil', pages, false);

		expect(await keysOf(at.universeId)).toEqual([
			['json/gate (2).json', false],
			['json/gate.json', false]
		]);
		// One record, and still two pages it could be of.
		const other = await world();
		await importExport(other, 'world-anvil', [pages[0]!]);
		await byPath(other.universeId, pages);
		await importExport(other, 'world-anvil', pages, false);
		expect(await keysOf(other.universeId)).toContainEqual(['json/gate.json', false]);

		// One page left under the title, and still two records: which one it is nothing says.
		await importExport(at, 'world-anvil', [pages[0]!], false);
		expect(await keysOf(at.universeId)).toEqual([
			['json/gate (2).json', true],
			['json/gate.json', false]
		]);
	});

	/** As an import before the pages had ids left them: no card says the id. */
	const forgetIds = async (universeId: string) => {
		await db.execute(sql`
			update proposal set evidence = evidence #- '{sourceRef,externalId}'
			where universe_id = ${universeId}
		`);
	};

	it('gives the id to the cards of the moved record’s entry, and to this source’s waiting ones', async () => {
		const at = await world();
		const both: Page = {
			...rat,
			entries: [...rat.entries, { name: 'The Cellar', summary: 'A cellar kept by Mother Sennah.' }]
		};
		const first = await importExport(at, 'world-anvil', [both]);
		const later = async (content: string) =>
			importExport(
				at,
				'world-anvil',
				[
					{
						...rat,
						text: article('a1', 'The Gilded Rat', content),
						entries: [{ name: 'The Gilded Rat', summary: content }]
					}
				],
				false
			);
		const setOutcome = (id: string, outcome: 'pending' | 'superseded') =>
			db.update(proposalTable).set({ outcome }).where(eq(proposalTable.id, id));
		const waiting = await later('An inn by the harbour with a new slate roof, kept by Sennah.');
		// Out of the way, or the next export would bring it up to date instead of filing its own.
		await setOutcome(waiting.proposals[0]!.id, 'superseded');
		const elsewhere = await later('An inn by the harbour with a new green door, kept by Sennah.');
		await setOutcome(waiting.proposals[0]!.id, 'pending');
		await db
			.update(importJob)
			.set({ sourceType: 'generic' })
			.where(eq(importJob.id, elsewhere.jobId));
		await byPath(at.universeId, [rat]);
		await forgetIds(at.universeId);

		await importExport(at, 'world-anvil', [both], false);

		const cards = await db
			.select({ id: proposalTable.id, evidence: proposalTable.evidence })
			.from(proposalTable)
			.where(eq(proposalTable.universeId, at.universeId));
		const idOf = new Map(
			cards.map((card) => [
				card.id,
				(card.evidence as { sourceRef: { externalId?: string } }).sourceRef.externalId
			])
		);
		const cardsOf = ({ proposals }: { proposals: { id: string; patch: unknown }[] }) =>
			proposals.map((row) => [(row.patch as { name: string }).name, idOf.get(row.id)]).sort();
		expect(cardsOf(first)).toEqual([
			['The Cellar', undefined],
			['The Gilded Rat', 'article:a1']
		]);
		expect(cardsOf(waiting)).toEqual([['The Gilded Rat', 'article:a1']]);
		expect(cardsOf(elsewhere)).toEqual([['The Gilded Rat', undefined]]);
	});

	it('still finds by path an edited page whose record could not move', async () => {
		const at = await world();
		const gate = (path: string, id: string, name: string): Page => ({
			path,
			text: article(id, name, `${name} stands by the harbour.`),
			entries: [{ name, summary: `${name} stands by the harbour.` }]
		});
		const north = gate('json/gate.json', 'g1', 'The North Gate');
		const south = gate('json/gate (2).json', 'g2', 'The South Gate');
		await importExport(at, 'world-anvil', [north, south]);
		await byPath(at.universeId, [north, south]);
		await forgetIds(at.universeId);
		await db
			.update(entity)
			.set({ name: 'The Black Heron', slug: 'the-black-heron' })
			.where(and(eq(entity.universeId, at.universeId), eq(entity.name, 'The North Gate')));
		const said = 'The North Gate stands by the harbour, and its bar is new.';
		const edited = {
			...north,
			text: article('g1', 'The North Gate', said),
			entries: [{ name: 'The North Gate', summary: said }]
		};

		// Alone in this export, and still two records under one title.
		const { proposals } = await importExport(at, 'world-anvil', [edited], false);

		expect(proposals).toMatchObject([
			{
				kind: 'update',
				patch: { beforeName: 'The Black Heron' },
				// No record is under the id yet, so this card's accept is what makes the entry's.
				evidence: { sourceRef: { externalId: 'article:g1', ownsFile: true } }
			}
		]);
	});

	it('moves no record for a job that read nothing', async () => {
		const at = await world();
		await importExport(at, 'world-anvil', [rat]);
		await byPath(at.universeId, [rat]);
		const changed = { ...rat, text: article('a1', 'The Gilded Rat', 'Now with a slate roof.') };

		const { result } = await importExport(at, 'world-anvil', [{ ...changed, fails: true }], false);

		expect(result.finalStatus).toBe('failed');
		expect(await keysOf(at.universeId)).toEqual([[rat.path, false]]);
	});

	it('marks neither page gone where two claim one id', async () => {
		const at = await world();
		await importExport(at, 'world-anvil', [rat]);
		const copy: Page = {
			path: 'json/a-copy.json',
			text: article('a1', 'The Gilded Rat', 'An inn by the harbour, copied.'),
			entries: []
		};

		await importExport(at, 'world-anvil', [copy, rat], false);

		expect(await keysOf(at.universeId)).toContainEqual(['article:a1', false]);
	});

	it('takes a page’s title for a name of its entry only while it is that entry’s name and kind', async () => {
		const at = await world();
		const hild: Page = {
			path: 'json/hild.json',
			text: article('a7', 'Hild', 'Hild keeps watch by the harbour.'),
			entries: [{ name: 'Hild', type: 'character', summary: 'Hild keeps watch.' }]
		};
		await importExport(at, 'world-anvil', [rat, hild]);
		// The GM renames the inn, and later gives its old name to another.
		await db
			.update(entity)
			.set({ name: 'The Black Heron', slug: 'the-black-heron' })
			.where(and(eq(entity.universeId, at.universeId), eq(entity.name, 'The Gilded Rat')));
		const other: Page = {
			path: 'json/a-wharf.json',
			text: article(
				'a2',
				'The Old Wharf',
				'Below the wharf, The Gilded Rat sells eels. Hilda Lane runs behind it.'
			),
			entries: [
				{ name: 'The Old Wharf', summary: 'A wharf of black planks.' },
				{ name: 'The Gilded Rat', summary: 'A stall that sells eels below the wharf.' },
				{ name: 'Hilda Lane', summary: 'A lane that runs behind the wharf.' }
			]
		};
		// The keeper's page now has the lane's name, and it is a person, not a lane.
		const renamed = { ...hild, text: article('a7', 'Hilda Lane', 'Hilda Lane keeps watch.') };

		const { proposals } = await importExport(at, 'world-anvil', [other, rat, renamed], false);

		const creates = proposals
			.filter((row) => row.kind === 'create')
			.map((row) => (row.patch as { name: string }).name);
		expect(creates.sort()).toEqual(['Hilda Lane', 'The Gilded Rat', 'The Old Wharf']);
	});

	/** Every card of the world, of whatever job, oldest first. */
	const cardsOf = async (universeId: string) =>
		db
			.select()
			.from(proposalTable)
			.where(eq(proposalTable.universeId, universeId))
			.orderBy(proposalTable.createdAt, proposalTable.rank);

	const named = (cards: { patch: unknown }[]) =>
		cards.map((row) => (row.patch as { name?: string }).name);

	const md = (path: string, text: string, entries: Page['entries'], ties?: Page['ties']) => ({
		path,
		text,
		entries,
		...(ties ? { ties } : {})
	});

	const scardo = md('Vito Scardo.md', 'Vito Scardo is a smuggler of the harbour.', [
		{ name: 'Vito Scardo', type: 'character', summary: 'A smuggler of the harbour.' }
	]);
	const orsola = md('Dama Orsola.md', 'Dama Orsola lends money in the harbour.', [
		{ name: 'Dama Orsola', type: 'character', summary: 'She lends money in the harbour.' }
	]);
	const session = md(
		'Session 3.md',
		'Vito Scardo owes Dama Orsola forty crowns.',
		[
			{ name: 'Vito Scardo', type: 'character', summary: 'He owes forty crowns.' },
			{ name: 'Dama Orsola', type: 'character', summary: 'She is owed forty crowns.' }
		],
		[{ from: 0, to: 1, label: 'ally of' }]
	);

	describe('cards left undecided (LOR-2006)', () => {
		it('files nothing over an unchanged export, and no twin of a card for a changed page', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [scardo, orsola, session], false);
			const first = await cardsOf(at.universeId);
			expect(named(first.filter((row) => row.kind === 'create')).sort()).toEqual([
				'Dama Orsola',
				'Vito Scardo'
			]);

			await importExport(at, 'obsidian', [scardo, orsola, session], false);
			expect(await cardsOf(at.universeId)).toEqual(first);

			const later = { ...session, text: `${session.text} He swears to pay at midwinter.` };
			const { proposals } = await importExport(at, 'obsidian', [later], false);
			expect(proposals).toEqual([]);
			const after = await cardsOf(at.universeId);
			expect(after.map((row) => [row.id, row.kind, row.outcome])).toEqual(
				first.map((row) => [row.id, row.kind, row.outcome])
			);
		});

		it('brings the card of a changed page up to date and says so', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [scardo], false);
			const [before] = await cardsOf(at.universeId);

			const changed = {
				...scardo,
				text: 'Vito Scardo is a smuggler who now runs the customs house.',
				entries: [
					{ name: 'Vito Scardo', type: 'character', summary: 'He now runs the customs house.' }
				]
			};
			const { proposals } = await importExport(at, 'obsidian', [changed], false);
			expect(proposals).toEqual([]);

			const cards = await cardsOf(at.universeId);
			expect(cards).toMatchObject([{ id: before!.id, outcome: 'pending' }]);
			expect((cards[0]!.patch as { body: string }).body).toBe('He now runs the customs house.');
			expect((cards[0]!.evidence as { contentHash: string }).contentHash).not.toBe(
				(before!.evidence as { contentHash: string }).contentHash
			);
			expect(importRationaleOf(cards[0]!.evidence, 'en')).toContain(
				'A later import updated this card'
			);
			expect(importRationaleOf(cards[0]!.evidence, 'it')).toContain(
				'Un’importazione successiva ha aggiornato questa scheda'
			);
		});

		it('leaves a card the GM turned down turned down', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [scardo, orsola], false);
			const cards = await cardsOf(at.universeId);
			const turned = cards.find((row) => (row.patch as { name: string }).name === 'Vito Scardo')!;
			await rejectProposal(db, { universeId: at.universeId, proposalId: turned.id });

			await importExport(
				at,
				'obsidian',
				[{ ...scardo, text: `${scardo.text} He limps.` }, session],
				false
			);
			const after = await cardsOf(at.universeId);
			expect(
				after.filter((row) => (row.patch as { name?: string }).name === 'Vito Scardo')
			).toMatchObject([{ id: turned.id, outcome: 'rejected' }]);
			// The tie to it has no end to stand on.
			expect(after.filter((row) => row.kind.startsWith('relation'))).toEqual([]);
		});

		it('files one card when two imports of a world read the same entry at once', async () => {
			const at = await world();
			// An entry to score against, so that both can be held after their reads.
			await importExport(at, 'obsidian', [orsola]);
			// Both have read the world's cards before either writes one.
			let reading = 2;
			let release!: () => void;
			const both = new Promise<void>((resolve) => (release = resolve));
			const meet = async () => {
				if (--reading === 0) release();
				await both;
			};
			await Promise.all([
				importExport(at, 'obsidian', [scardo], false, meet),
				importExport(
					at,
					'obsidian',
					[{ ...scardo, path: 'People/Scardo.md', text: 'Vito Scardo smuggles in the harbour.' }],
					false,
					meet
				)
			]);
			expect(named(await cardsOf(at.universeId))).toEqual(['Dama Orsola', 'Vito Scardo']);
		});

		it('adds to a waiting card what another page says on a later import', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [scardo], false);
			const [before] = await cardsOf(at.universeId);
			const rumour = md('Rumours.md', 'Vito Scardo now runs the customs house.', [
				{ name: 'Vito Scardo', type: 'character', summary: 'He now runs the customs house.' }
			]);
			await importExport(at, 'obsidian', [rumour], false, undefined, true);

			const cards = await cardsOf(at.universeId);
			expect(cards).toMatchObject([{ id: before!.id, evidence: { version: 1 } }]);
			expect((cards[0]!.patch as { body: string }).body).toBe(
				'A smuggler of the harbour.\n\nVito Scardo now runs the customs house.'
			);
		});

		it('keeps a turned down tie turned down once its entries are accepted', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [session], false);
			const cards = await cardsOf(at.universeId);
			const tie = cards.find((row) => row.kind === 'relation')!;
			await rejectProposal(db, { universeId: at.universeId, proposalId: tie.id });
			for (const card of cards.filter((row) => row.kind === 'create')) {
				await acceptProposal(db, { proposalId: card.id });
			}

			await importExport(at, 'obsidian', [{ ...session, text: `${session.text} Unpaid.` }], false);
			expect((await cardsOf(at.universeId)).filter((row) => row.kind === 'relation')).toMatchObject(
				[{ id: tie.id, outcome: 'rejected' }]
			);
		});

		it('proposes a different thing of a turned down name: another kind, or another export', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [scardo], false);
			const [turned] = await cardsOf(at.universeId);
			await rejectProposal(db, { universeId: at.universeId, proposalId: turned!.id });
			const again = md('Gossip.md', 'Vito Scardo sails at night.', [
				{ name: 'Vito Scardo', type: 'character', summary: 'He sails at night.' }
			]);
			expect((await importExport(at, 'obsidian', [again], false)).proposals).toEqual([]);
			const bishop: Page = {
				path: 'json/vito.json',
				text: article('v1', 'Vito Scardo', 'A bishop of the north.'),
				entries: [{ name: 'Vito Scardo', type: 'character', summary: 'A bishop.' }]
			};
			expect((await importExport(at, 'world-anvil', [bishop], false)).proposals).toHaveLength(1);

			const other = await world();
			await importExport(other, 'obsidian', [scardo], false);
			const [card] = await cardsOf(other.universeId);
			await rejectProposal(db, { universeId: other.universeId, proposalId: card!.id });
			const inn = md('Inns.md', 'Vito Scardo is the name of an inn.', [
				{ name: 'Vito Scardo', type: 'place', summary: 'An inn.' }
			]);
			expect((await importExport(other, 'obsidian', [inn], false)).proposals).toHaveLength(1);
		});

		it('states a tie once, and keeps a turned down one turned down', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [scardo, orsola]);
			await importExport(at, 'obsidian', [session], false);
			const isTie = (row: { kind: string }) => row.kind.startsWith('relation');
			const ties = (await cardsOf(at.universeId)).filter(isTie);
			expect(ties.map((row) => row.kind)).toEqual(['relation']);

			const again = { ...session, text: `${session.text} Still unpaid.` };
			await importExport(at, 'obsidian', [again], false);
			expect((await cardsOf(at.universeId)).filter(isTie).map((row) => row.id)).toEqual([
				ties[0]!.id
			]);

			await rejectProposal(db, { universeId: at.universeId, proposalId: ties[0]!.id });
			await importExport(
				at,
				'obsidian',
				[{ ...session, text: `${session.text} Forgiven, says nobody.` }],
				false
			);
			expect((await cardsOf(at.universeId)).filter(isTie)).toMatchObject([
				{ id: ties[0]!.id, outcome: 'rejected' }
			]);
		});

		it('asks once about a predicate the world does not have, over two imports', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [scardo, orsola]);
			const owes = { ...session, ties: [{ from: 0, to: 1, label: 'owes money to' }] };
			await importExport(at, 'obsidian', [owes], false);
			await importExport(at, 'obsidian', [{ ...owes, text: `${owes.text} Still.` }], false);
			const questions = (await cardsOf(at.universeId)).filter(
				(row) => row.kind === 'relation_type_new'
			);
			expect(questions).toMatchObject([{ patch: { relations: [expect.anything()] } }]);

			await rejectProposal(db, { universeId: at.universeId, proposalId: questions[0]!.id });
			await importExport(at, 'obsidian', [{ ...owes, text: `${owes.text} Again.` }], false);
			expect(
				(await cardsOf(at.universeId)).filter((row) => row.kind === 'relation_type_new')
			).toMatchObject([{ id: questions[0]!.id, outcome: 'rejected' }]);
		});

		it('rewrites the undecided update of a changed page, and withdraws one it no longer says', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [scardo]);
			const page = (summary: string) => ({
				...scardo,
				text: `Vito Scardo. ${summary}`,
				entries: [{ name: 'Vito Scardo', type: 'character', summary }]
			});
			const updates = async () =>
				(await cardsOf(at.universeId)).filter((row) => row.kind === 'update');

			await importExport(at, 'obsidian', [page('A smuggler who limps.')], false);
			const [first] = await updates();
			await importExport(at, 'obsidian', [page('A smuggler who is blind.')], false);
			expect(await updates()).toMatchObject([
				{ id: first!.id, outcome: 'pending', patch: { after: 'A smuggler who is blind.' } }
			]);

			// Back to what the entry says.
			await importExport(at, 'obsidian', [page('A smuggler of the harbour.')], false);
			expect(await updates()).toMatchObject([{ id: first!.id, outcome: 'superseded' }]);
		});
	});

	describe('LOR-2172: a tie the new version of a page no longer states', () => {
		const entries = [
			{ name: 'Mira Doss', type: 'character', summary: 'She minds the lamp.' },
			{ name: 'The Lamp Tower', summary: 'A tower on the rocks.' }
		];
		// The tie is quoted from the first twenty characters of the page.
		const before: Page = {
			path: 'Mira Doss.md',
			text: 'Mira keeps the tower and nobody else. The Lamp Tower is old.',
			entries,
			ties: [{ from: 0, to: 1, label: 'located in' }]
		};
		const after: Page = {
			path: 'Mira Doss.md',
			text: 'Mira left the tower after the first night. The Lamp Tower is old.',
			entries
		};

		const tiesOf = (universeId: string) =>
			db
				.select()
				.from(claim)
				.where(and(eq(claim.universeId, universeId), isNotNull(claim.objectEntityId)));
		const endings = <Row extends { patch: unknown }>(rows: Row[]) =>
			rows.filter((row) => typeof (row.patch as { ends?: unknown }).ends === 'string');

		it('offers to end it, ends it only on accept, takes it back on undo and does not ask twice', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [before]);
			expect(await tiesOf(at.universeId)).toMatchObject([{ status: 'active' }]);

			const { proposals } = await importExport(at, 'obsidian', [after], false);
			const [card, ...others] = endings(proposals);
			expect(others).toEqual([]);
			expect(importRationaleOf(card!.evidence, 'en')).toBe(
				'"Mira Doss.md" no longer says this. It said: "Mira keeps the tower". Accepting ends the link.'
			);
			// Nothing ends by itself.
			expect(await tiesOf(at.universeId)).toMatchObject([{ status: 'active' }]);

			await acceptProposal(db, { proposalId: card!.id });
			expect(await tiesOf(at.universeId)).toMatchObject([{ status: 'superseded' }]);
			await undoAcceptedProposal(db, { universeId: at.universeId, proposalId: card!.id });
			expect(await tiesOf(at.universeId)).toMatchObject([{ status: 'active' }]);

			await rejectProposal(db, { universeId: at.universeId, proposalId: card!.id });
			const again = await importExport(
				at,
				'obsidian',
				[{ ...after, text: `${after.text} Salt on the steps.` }],
				false
			);
			expect(endings(again.proposals)).toEqual([]);
		});

		it('leaves a tie whose words are still on the page, or that the page says anew', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [before]);
			const appended = await importExport(
				at,
				'obsidian',
				[{ ...before, ties: [], text: `${before.text} Salt on the steps.` }],
				false
			);
			expect(endings(appended.proposals)).toEqual([]);
			const reworded = await importExport(
				at,
				'obsidian',
				[
					{ ...after, text: 'The keeper is Mira still. The Lamp Tower is old.', ties: before.ties! }
				],
				false
			);
			expect(endings(reworded.proposals)).toEqual([]);
			// The new words are remembered: a later reading that misses the tie still finds them.
			const missed = await importExport(
				at,
				'obsidian',
				[{ ...after, text: 'The keeper is Mira still. The Lamp Tower is older.' }],
				false
			);
			expect(endings(missed.proposals)).toEqual([]);
		});

		const tower: Page = {
			path: 'The Lamp Tower.md',
			text: 'The keeper here is Mira Doss. The stairs are steep.',
			entries: [entries[1]!, entries[0]!],
			ties: [{ from: 1, to: 0, label: 'located in' }]
		};
		const changedTower = (text: string): Page => ({ ...tower, text, ties: undefined! });

		it('does not ask while another file that did not change states the tie, and asks once both have dropped it', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [before, tower]);
			expect(await tiesOf(at.universeId)).toMatchObject([{ status: 'active' }]);

			const one = await importExport(at, 'obsidian', [after, tower], false);
			expect(endings(one.proposals)).toEqual([]);
			// Nor when the other file is not in the upload at all.
			const alone = await importExport(
				at,
				'obsidian',
				[{ ...after, text: `${after.text} Salt on the steps.` }],
				false
			);
			expect(endings(alone.proposals)).toEqual([]);

			const both = await importExport(
				at,
				'obsidian',
				[
					{ ...after, text: `${after.text} Again.` },
					changedTower('Nobody keeps the tower now. The stairs are steep.')
				],
				false
			);
			expect(endings(both.proposals)).toHaveLength(1);
		});

		it('does not ask about a tie the GM has written too, and leaves it on accept', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [before]);
			const [read] = await tiesOf(at.universeId);
			const byHand = async () => {
				await db.insert(claim).values({
					universeId: at.universeId,
					subjectEntityId: read!.subjectEntityId,
					predicateId: read!.predicateId,
					objectEntityId: read!.objectEntityId,
					sourceKind: 'gm',
					authorKind: 'human'
				});
			};
			const gone = await importExport(at, 'obsidian', [after], false);
			const [card] = endings(gone.proposals);
			// Written after the card was raised: accepting ends the file's tie and not the GM's.
			await byHand();
			await acceptProposal(db, { proposalId: card!.id });
			expect(
				(await tiesOf(at.universeId)).map((row) => [row.sourceKind, row.status]).sort()
			).toEqual([
				['gm', 'active'],
				['import', 'superseded']
			]);
			await undoAcceptedProposal(db, { universeId: at.universeId, proposalId: card!.id });

			// The card waits; the next version of the file finds the GM's own claim and withdraws it.
			const next = await importExport(
				at,
				'obsidian',
				[{ ...after, text: `${after.text} Salt on the steps.` }],
				false
			);
			expect(endings(next.proposals)).toEqual([]);
			const [row] = await db.select().from(proposalTable).where(eq(proposalTable.id, card!.id));
			expect(row!.outcome).toBe('superseded');
		});

		it('asks again, after a no, only once the file has said the tie and dropped it anew', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [before]);
			const first = await importExport(at, 'obsidian', [after], false);
			const [card] = endings(first.proposals);
			await rejectProposal(db, { universeId: at.universeId, proposalId: card!.id });

			const still = await importExport(
				at,
				'obsidian',
				[{ ...after, text: `${after.text} Still gone.` }],
				false
			);
			expect(endings(still.proposals)).toEqual([]);

			// The file back as the world holds it is not even read, and says the tie all the same.
			await importExport(at, 'obsidian', [before], false);
			const dropped = await importExport(
				at,
				'obsidian',
				[{ ...after, text: `${after.text} Gone again.` }],
				false
			);
			expect(endings(dropped.proposals)).toHaveLength(1);
		});

		it('withdraws the question when the page says the tie again', async () => {
			const at = await world();
			await importExport(at, 'obsidian', [before]);
			const gone = await importExport(at, 'obsidian', [after], false);
			const [card] = endings(gone.proposals);
			await importExport(at, 'obsidian', [before], false);
			const [row] = await db.select().from(proposalTable).where(eq(proposalTable.id, card!.id));
			expect(row!.outcome).toBe('superseded');
		});
	});
});
