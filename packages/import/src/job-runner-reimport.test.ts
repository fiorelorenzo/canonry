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
import { and, closeDb, eq, sql, type Db } from '@canonry/db';
import {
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
import type { Embedder } from '@canonry/copilot';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';
import { GatewayDriver, type ImportModel } from './gateway-driver.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { ArchiveSourceReader } from './archive.js';
import { documentsForPlaybook } from './documents.js';
import { InMemoryImageStore } from './images.js';
import { acceptImportProposal, admitAndCreateImportJob, ImportJobRunner } from './job-runner.js';
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';

const embed: Embedder = async (texts) => texts.map(() => [0, 0, 0]);

interface Page {
	path: string;
	text: string;
	entries: { name: string; summary: string; type?: string; aliases?: string[] }[];
	/** The model fails on this page. */
	fails?: true;
}

/** A model that reads each page, proposes what it names and finishes. */
function scripted(pages: Page[]) {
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
		{ name: 'job_finish', input: { outcome: 'completed', summary: '' } }
	]);
	let index = 0;
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async () => {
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
		accept = true
	) {
		const playbook = await loadBuiltinPlaybook(playbookId);
		const reader = ArchiveSourceReader.open(
			zipSync(Object.fromEntries(pages.map((page) => [page.path, strToU8(page.text)])))
		);
		const documents = await documentsForPlaybook(playbookId, reader);
		const inOrder = documents.map((doc) => pages.find((page) => page.path === doc.sourcePath)!);
		const model: ImportModel = {
			languageModel: scripted(inOrder),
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
			driver: new GatewayDriver({
				parallel: 1,
				gateway: (inner) => inner,
				models: { resolve: async () => model }
			}),
			dbJobId: admission.jobId,
			universeId: at.universeId,
			sourceSystem: playbookId,
			userId: at.userId,
			playbook,
			documents,
			sources: reader,
			images: new InMemoryImageStore(),
			budget: { maxCredits: 1000 },
			similarity: () => 0.1,
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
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
			.where(eq(proposalPlan.importJobId, admission.jobId));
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
		const waiting = await later('An inn by the harbour with a new slate roof, kept by Sennah.');
		const elsewhere = await later('An inn by the harbour with a new green door, kept by Sennah.');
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
});
