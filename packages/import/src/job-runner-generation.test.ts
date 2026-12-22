/**
 * Guardrail 4 and guardrail 2 in the import engine: a run stops when the world's generation is
 * switched off under it, and what a parser read is the GM's own, not AI text.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, assert, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	and,
	closeDb,
	eq,
	findEntityBySourceRef,
	getImportJob,
	isNull,
	type Db
} from '@canonry/db';
import {
	claim,
	entity,
	PARSED_IMPORT_MODEL_ID,
	proposal as proposalTable,
	relationType,
	revision,
	universe,
	user
} from '@canonry/db/schema';
import type { Embedder } from '@canonry/copilot';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';
import type { ImportDriver, ImportJob, JobEvent } from './driver.js';
import { loadBuiltinPlaybook, type LoadedPlaybook } from './playbook.js';
import { InMemorySourceReader } from './sources.js';
import { InMemoryImageStore } from './images.js';
import {
	acceptImportProposal,
	admitAndCreateImportJob,
	ImportJobRunner,
	type RunImportJobParams
} from './job-runner.js';
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';
import { parseOutcomeNote } from './outcome-note.js';

const stubEmbed: Embedder = async (texts) => texts.map(() => [0, 0, 0]);

const FILES: Record<string, string> = {
	'Characters/Tam.md': '# Tam\n\nTam keeps the toll at Cairnmouth for the Toll Company.\n',
	'Factions/Toll.md': '# Toll Company\n\nThe Toll Company collects on the marsh road.\n',
	'Vale/Notes.md': '# Notes\n\nThe vale floods every spring.\n',
	'Khar/Notes.md': '# Notes\n\nKhar trades salt for iron.\n'
};
const documentsFor = (...paths: string[]) =>
	paths.map((sourcePath, index) => ({ id: `doc-${index + 1}`, sourcePath }));
const DOCUMENTS = documentsFor('Characters/Tam.md', 'Factions/Toll.md');

function sourceOf(evidence: unknown): { contentHash: string; path: string } {
	assert(typeof evidence === 'object' && evidence !== null);
	assert('contentHash' in evidence && typeof evidence.contentHash === 'string');
	assert('sourceRef' in evidence && typeof evidence.sourceRef === 'object');
	const ref = evidence.sourceRef;
	assert(ref !== null && 'path' in ref && typeof ref.path === 'string');
	return { contentHash: evidence.contentHash, path: ref.path };
}

/** A driver that reads each document as one entry named by its heading, the first a character
 * and the others factions; `beforeDocument` runs between documents, and `alsoNamed` is someone
 * else the first document is read as naming. */
function scriptedDriver(
	beforeDocument: (index: number) => Promise<void> = async () => {},
	alsoNamed?: string
) {
	const state = { handed: [] as string[], cancelled: false };
	const driver: ImportDriver = {
		cancel: () => {
			state.cancelled = true;
		},
		startJob(job: ImportJob) {
			async function* events(): AsyncGenerator<JobEvent> {
				for (const [index, document] of job.documents.entries()) {
					await beforeDocument(index);
					state.handed.push(document.id);
					const text = FILES[document.sourcePath]!;
					const [, name = '', body = ''] = /^# (.+)\n\n([\s\S]+?)\n$/.exec(text) ?? [];
					yield {
						type: 'proposal',
						jobId: job.id,
						documentId: document.id,
						step: index + 1,
						proposal: {
							kind: 'entity',
							payload: {
								localId: `e${index}`,
								type: index === 0 ? 'character' : 'faction',
								name,
								aliases: [],
								summary: body,
								sourceRef: { documentId: document.id, path: document.sourcePath },
								evidenceSpan: { start: 0, end: text.length },
								images: [],
								language: 'en'
							}
						}
					};
					if (index === 0 && alsoNamed) {
						yield {
							type: 'proposal',
							jobId: job.id,
							documentId: document.id,
							step: index + 1,
							proposal: {
								kind: 'entity',
								payload: {
									localId: 'also',
									type: 'place',
									name: alsoNamed,
									aliases: [],
									summary: body,
									sourceRef: { documentId: document.id, path: document.sourcePath },
									evidenceSpan: { start: 0, end: text.length },
									images: [],
									language: 'en'
								}
							}
						};
					}
					yield {
						type: 'progress',
						jobId: job.id,
						documentId: document.id,
						step: index + 1,
						status: 'finished',
						entityCount: 1,
						relationCount: 0,
						detail: ''
					};
				}
			}
			return Object.assign(events(), { jobId: job.id });
		}
	};
	return { driver, state };
}

describe('the import engine and the generation switch', () => {
	let db: Db;
	let userId: string;
	let playbook: LoadedPlaybook;

	beforeAll(async () => {
		db = openTestDb();
		playbook = await loadBuiltinPlaybook('obsidian');
		userId = `gen-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({ id: userId, name: 'Gen', email: `${userId}@example.test` });
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.ownerUserId, userId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	async function makeUniverse(aiEnabled = true): Promise<string> {
		const [row] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Switch',
				slug: `switch-${randomUUID().slice(0, 8)}`,
				kind: 'homebrew',
				aiEnabled
			})
			.returning();
		return row!.id;
	}

	async function run(
		universeId: string,
		driver: ImportDriver,
		extra: Partial<RunImportJobParams> = {},
		documents = DOCUMENTS
	) {
		const admission = await admitAndCreateImportJob(db, {
			universeId,
			createdBy: userId,
			sourceType: 'obsidian',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: '/tmp/switch.zip',
			artefactBytes: 100,
			artefactSha256: createHash('sha256').update(randomUUID()).digest('hex'),
			documentCount: documents.length,
			budgetCredits: 1000,
			estimate: { documentCount: documents.length, estimatedMinutes: 1, estimatedCredits: 2 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		if (!admission.admitted) throw new Error('not admitted');
		const result = await new ImportJobRunner().run({
			db,
			driver,
			dbJobId: admission.jobId,
			universeId,
			sourceSystem: 'obsidian',
			userId: null,
			playbook,
			documents,
			sources: new InMemorySourceReader({ files: FILES }),
			images: new InMemoryImageStore(),
			budget: { maxCredits: 1000 },
			similarity: async () => 0,
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
			embedRelationLabel: stubEmbed,
			timeoutMs: 60_000,
			...extra
		});
		const proposals = await db
			.select()
			.from(proposalTable)
			.where(eq(proposalTable.universeId, universeId));
		return { jobId: admission.jobId, result, proposals };
	}

	const switchOff = (universeId: string) =>
		db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, universeId));

	it('stops a running import before the next step once generation is switched off', async () => {
		const universeId = await makeUniverse();
		const scripted = scriptedDriver(async (index) => {
			if (index === 1) await switchOff(universeId);
		});

		const { jobId, result, proposals } = await run(universeId, scripted.driver);

		expect(result.finalStatus).toBe('stopped_at_ceiling');
		expect(scripted.state.cancelled).toBe(true);
		// The second document was never materialised: nothing of it is proposed or ticked off.
		expect(proposals).toMatchObject([{ patch: { name: 'Tam' } }]);
		const job = await getImportJob(db, jobId);
		expect(job.status).toBe('stopped_at_ceiling');
		expect(parseOutcomeNote(job.outcomeNote)).toMatchObject({
			kind: 'generation_off',
			documents: 1,
			proposals: 1
		});
		expect(job.checkpoint).toHaveProperty(['documents', 'doc-1']);
		expect(job.checkpoint).not.toHaveProperty(['documents', 'doc-2']);
	});

	it('does not stop a parser run, which needs no generation', async () => {
		const universeId = await makeUniverse(false);
		const scripted = scriptedDriver();

		const { result, proposals } = await run(universeId, scripted.driver, { reading: 'rules' });

		expect(result.finalStatus).toBe('finished');
		expect(proposals).toHaveLength(2);
	});

	it('accepts what a parser read as the GM’s own text, and lets a model read the file later', async () => {
		const universeId = await makeUniverse(false);
		const { jobId, proposals } = await run(universeId, scriptedDriver().driver, {
			reading: 'rules'
		});
		for (const row of proposals) {
			const { contentHash, path } = sourceOf(row.evidence);
			await acceptImportProposal(db, {
				proposalId: row.id,
				decidedBy: userId,
				sourceSystem: 'obsidian',
				externalId: path,
				sourceUrl: null,
				contentHash,
				importJobId: jobId
			});
		}

		const written = await db.select().from(revision).where(eq(revision.universeId, universeId));
		expect(written.map((row) => [row.authorKind, row.authorUserId])).toEqual([
			['human', userId],
			['human', userId]
		]);

		// A relation the export declares is the GM's claim too.
		const entries = await db.select().from(entity).where(eq(entity.universeId, universeId));
		const byName = new Map(entries.map((row) => [row.name, row.id]));
		const [memberOf] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(isNull(relationType.universeId), eq(relationType.label, 'member of')));
		const [relation] = await db
			.insert(proposalTable)
			.values({
				universeId,
				trigger: 'import',
				origin: 'import',
				kind: 'relation',
				targetEntityId: byName.get('Tam')!,
				relatedEntityId: byName.get('Toll Company')!,
				relationTypeId: memberOf!.id,
				patch: {},
				rationale: 'listed in the export',
				evidence: {},
				modelId: PARSED_IMPORT_MODEL_ID,
				outcome: 'pending'
			})
			.returning();
		await acceptProposal(db, { proposalId: relation!.id, decidedBy: userId });
		const claims = await db.select().from(claim).where(eq(claim.proposalId, relation!.id));
		expect(claims).toMatchObject([{ sourceKind: 'gm', authorKind: 'human' }]);

		const again = scriptedDriver();
		const rules = await run(universeId, again.driver, { reading: 'rules' });
		expect(rules.result.documents.map((doc) => doc.status)).toEqual([
			'skipped_unchanged',
			'skipped_unchanged'
		]);
		expect(again.state.handed).toEqual([]);

		await db.update(universe).set({ aiEnabled: true }).where(eq(universe.id, universeId));
		const read = scriptedDriver();
		await run(universeId, read.driver);
		expect(read.state.handed).toEqual(['doc-1', 'doc-2']);
	});

	it('proposes nothing over the text or name of a file unchanged since a parser read it', async () => {
		const universeId = await makeUniverse(false);
		const documents = DOCUMENTS.slice(0, 1);
		const { jobId, proposals } = await run(
			universeId,
			scriptedDriver().driver,
			{ reading: 'rules' },
			documents
		);
		const { contentHash, path } = sourceOf(proposals[0]!.evidence);
		await acceptImportProposal(db, {
			proposalId: proposals[0]!.id,
			decidedBy: userId,
			sourceSystem: 'obsidian',
			externalId: path,
			sourceUrl: null,
			contentHash,
			importJobId: jobId
		});
		await db
			.update(entity)
			.set({ name: 'Tam the Elder', body: 'Edited by the GM since.' })
			.where(eq(entity.universeId, universeId));
		await db.update(universe).set({ aiEnabled: true }).where(eq(universe.id, universeId));

		const read = scriptedDriver();
		const second = await run(universeId, read.driver, {}, documents);

		expect(read.state.handed).toEqual(['doc-1']);
		expect(second.proposals.filter((row) => row.outcome === 'pending')).toEqual([]);
	});

	it('proposes each of two notes of the same name read by the parser', async () => {
		const universeId = await makeUniverse(false);

		const { proposals } = await run(
			universeId,
			scriptedDriver().driver,
			{ reading: 'rules' },
			documentsFor('Vale/Notes.md', 'Khar/Notes.md')
		);

		expect(proposals.map((row) => row.patch)).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ body: 'The vale floods every spring.' }),
				expect.objectContaining({ body: 'Khar trades salt for iron.' })
			])
		);
		expect(proposals).toHaveLength(2);
	});

	it('proposes someone else a model finds in a file a parser read', async () => {
		const universeId = await makeUniverse(false);
		const documents = DOCUMENTS.slice(0, 1);
		const { jobId, proposals } = await run(
			universeId,
			scriptedDriver().driver,
			{ reading: 'rules' },
			documents
		);
		const { contentHash, path } = sourceOf(proposals[0]!.evidence);
		await acceptImportProposal(db, {
			proposalId: proposals[0]!.id,
			decidedBy: userId,
			sourceSystem: 'obsidian',
			externalId: path,
			sourceUrl: null,
			contentHash,
			importJobId: jobId
		});
		await db.update(universe).set({ aiEnabled: true }).where(eq(universe.id, universeId));

		const read = scriptedDriver(undefined, 'Cairnmouth');
		const second = await run(universeId, read.driver, {}, documents);

		expect(second.proposals.filter((row) => row.outcome === 'pending')).toMatchObject([
			{ kind: 'create', patch: { name: 'Cairnmouth' } }
		]);
	});

	const acceptAll = async (rows: (typeof proposalTable.$inferSelect)[], jobId: string) => {
		for (const row of rows) {
			const { contentHash, path } = sourceOf(row.evidence);
			await acceptImportProposal(db, {
				proposalId: row.id,
				decidedBy: userId,
				sourceSystem: 'obsidian',
				externalId: path,
				sourceUrl: null,
				contentHash,
				importJobId: jobId
			});
		}
	};

	/** A note with a hidden line, read by the parser and accepted, then edited at the source so
	 * that the hidden line is gone. */
	async function parsedThenEditedAtSource(between: (universeId: string) => Promise<void>) {
		const universeId = await makeUniverse(false);
		const documents = documentsFor('Places/Gate.md');
		FILES['Places/Gate.md'] = '# Gate\n\nThe gate.\n:::gmnote\n- he is Vex\n:::\n';
		const first = await run(universeId, scriptedDriver().driver, { reading: 'rules' }, documents);
		await acceptAll(first.proposals, first.jobId);
		await between(universeId);

		FILES['Places/Gate.md'] = '# Gate\n\nThe gate is old.\n\nIt has been shut for years.\n';
		const second = await run(universeId, scriptedDriver().driver, { reading: 'rules' }, documents);
		return second.proposals.filter((row) => row.outcome === 'pending');
	}

	it('offers a parser’s whole new text over its own, a hidden line removed included', async () => {
		const pending = await parsedThenEditedAtSource(async () => {});

		expect(pending).toMatchObject([
			{ kind: 'update', patch: { after: 'The gate is old.\n\nIt has been shut for years.' } }
		]);
	});

	/** The GM adds a line to the world's one entry. */
	async function editedByGm(universeId: string) {
		const [row] = await db.select().from(entity).where(eq(entity.universeId, universeId));
		const body = `${row!.body}\n\nAdded by the GM.`;
		await db.update(entity).set({ body }).where(eq(entity.id, row!.id));
		await db.insert(revision).values({
			universeId,
			entityId: row!.id,
			authorKind: 'human',
			authorUserId: userId,
			name: row!.name,
			body
		});
	}

	const conflict = {
		kind: 'update',
		rationale: expect.stringContaining('changed, and so did this entry'),
		patch: { after: 'The gate is old.\n\nIt has been shut for years.' }
	};

	it('raises a conflict when the file changed and the GM had edited the entry', async () => {
		const pending = await parsedThenEditedAtSource(editedByGm);

		expect(pending).toMatchObject([conflict]);
	});

	it('still calls it a conflict after an update accepted over the GM’s edit', async () => {
		// The accept merges the edit and the parser's change, under the parser's mark.
		const pending = await parsedThenEditedAtSource(async (universeId) => {
			const documents = documentsFor('Places/Gate.md');
			FILES['Places/Gate.md'] = '# Gate\n\nThe black gate.\n:::gmnote\n- he is Vex\n:::\n';
			const update = await run(
				universeId,
				scriptedDriver().driver,
				{ reading: 'rules' },
				documents
			);
			await editedByGm(universeId);
			await acceptAll(pendingOf(update.proposals), update.jobId);
			const [row] = await db.select().from(entity).where(eq(entity.universeId, universeId));
			expect(row!.body).toContain('Added by the GM.');
		});

		expect(pending).toMatchObject([conflict]);
	});

	it('leaves an edited text alone when only the note’s name changed at the source', async () => {
		const universeId = await makeUniverse(false);
		const documents = documentsFor('Places/Gate.md');
		FILES['Places/Gate.md'] = '# Gate\n\nThe gate.\n';
		const first = await run(universeId, scriptedDriver().driver, { reading: 'rules' }, documents);
		await acceptAll(first.proposals, first.jobId);
		await editedByGm(universeId);

		FILES['Places/Gate.md'] = '# Gate House\n\nThe gate.\n';
		const second = await run(universeId, scriptedDriver().driver, { reading: 'rules' }, documents);

		const pending = pendingOf(second.proposals);
		expect(pending).toMatchObject([{ kind: 'update', patch: { name: 'Gate House' } }]);
		expect(pending[0]!.patch).not.toHaveProperty('after');
	});

	const pendingOf = <T extends { outcome: string }>(rows: T[]) =>
		rows.filter((row) => row.outcome === 'pending');

	/** A file that names its own subject and somebody else: both accepted from a first read, then
	 * changed at the source and read again. `parsedFirst` reads it with the parser beforehand. */
	async function twoInOneFile(parsedFirst: boolean) {
		const universeId = await makeUniverse(true);
		const documents = documentsFor('People/Warden.md');
		FILES['People/Warden.md'] = '# Warden\n\nThe Warden keeps the gate at Cairnmouth.\n';
		if (parsedFirst) {
			const parsed = await run(
				universeId,
				scriptedDriver().driver,
				{ reading: 'rules' },
				documents
			);
			await acceptAll(parsed.proposals, parsed.jobId);
		}
		const read = () => scriptedDriver(undefined, 'Cairnmouth').driver;
		const first = await run(universeId, read(), {}, documents);
		// The file's subject first, so its record starts there whatever order the rows come in.
		await acceptAll(
			pendingOf(first.proposals).sort((a) =>
				(a.patch as { name: string }).name === 'Warden' ? -1 : 1
			),
			first.jobId
		);
		const entries = await db.select().from(entity).where(eq(entity.universeId, universeId));
		const idOf = new Map(entries.map((row) => [row.name, row.id]));
		const holder = () => findEntityBySourceRef(db, universeId, 'obsidian', 'People/Warden.md');
		const again = await run(universeId, scriptedDriver().driver, {}, documents);

		FILES['People/Warden.md'] =
			'# Warden\n\nThe Warden keeps the gate at Cairnmouth, and the keys of the harbour.\n';
		const changed = await run(universeId, read(), {}, documents);
		const seen = new Set(again.proposals.map((row) => row.id));
		return {
			idOf,
			holder: await holder(),
			skippedAgain: again.result.documents.map((doc) => doc.status),
			fresh: pendingOf(changed.proposals).filter((row) => !seen.has(row.id))
		};
	}

	it.each([
		['after a parser read it', true],
		['read by a model from the start', false]
	])('keeps a file’s record on its own entry, %s', async (_, parsedFirst) => {
		const { idOf, holder, skippedAgain, fresh } = await twoInOneFile(parsedFirst);

		expect(idOf.size).toBe(2);
		expect(holder).toMatchObject({ entityId: idOf.get('Warden') });
		expect(skippedAgain).toEqual(['skipped_unchanged']);
		// Each sighting is offered over its own entry: nobody is renamed into somebody else.
		expect(fresh.filter((row) => row.kind === 'create')).toEqual([]);
		for (const row of fresh) {
			const name = (row.patch as { name: string }).name;
			expect(row.targetEntityId).toBe(idOf.get(name));
		}
		expect(fresh.map((row) => row.targetEntityId)).toContain(idOf.get('Warden'));
	});

	it.each([
		['a file that still names both', true],
		['a later read that finds the subject alone', false]
	])('never renames another entry into the file’s subject, in %s', async (_, both) => {
		const universeId = await makeUniverse(true);
		const documents = documentsFor('Places/Gate.md');
		FILES['Places/Gate.md'] = '# Gate\n\nMira keeps the Gate by night.\n';
		const first = await run(universeId, scriptedDriver(undefined, 'Mira').driver, {}, documents);
		// Mira first, so the file's record is on her and not on the file's own subject.
		const byName = (name: string) =>
			first.proposals.filter((row) => (row.patch as { name: string }).name === name);
		await acceptAll(byName('Mira'), first.jobId);
		await acceptAll(byName('Gate'), first.jobId);

		FILES['Places/Gate.md'] = '# Gate\n\nMira keeps the Gate by night, and by day.\n';
		const read = scriptedDriver(undefined, both ? 'Mira' : undefined);
		const second = await run(universeId, read.driver, {}, documents);

		const entries = await db.select().from(entity).where(eq(entity.universeId, universeId));
		const idOf = new Map(entries.map((row) => [row.name, row.id]));
		const pending = pendingOf(second.proposals);
		expect(pending.length).toBeGreaterThan(0);
		for (const row of pending) {
			expect(row.targetEntityId).toBe(idOf.get((row.patch as { name: string }).name));
		}
	});

	it.each(['rules', 'model'] as const)(
		'keeps a renamed note on its own entry when another note has its old name, read by %s',
		async (reading) => {
			const universeId = await makeUniverse(true);
			const documents = documentsFor('Places/Inn.md', 'Towns/Inn.md');
			FILES['Places/Inn.md'] = '# Inn\n\nAn inn by the ford.\n';
			FILES['Towns/Inn.md'] = '# Inn\n\nAn inn under the lake.\n';
			const first = await run(universeId, scriptedDriver().driver, { reading: 'rules' }, documents);
			await acceptAll(first.proposals, first.jobId);
			const drowned = await findEntityBySourceRef(db, universeId, 'obsidian', 'Towns/Inn.md');
			await db
				.update(entity)
				.set({ name: 'The Drowned Inn', slug: 'the-drowned-inn' })
				.where(eq(entity.id, drowned!.entityId));

			FILES['Towns/Inn.md'] = '# Inn\n\nAn inn under the lake, with a bell that rings at night.\n';
			const second = await run(universeId, scriptedDriver().driver, { reading }, documents);

			expect(pendingOf(second.proposals).map((row) => row.targetEntityId)).toEqual([
				drowned!.entityId
			]);
		}
	);
});
