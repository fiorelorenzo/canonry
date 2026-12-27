/**
 * LOR-1962: what a Kanka export hides from players stays hidden through the job and the accept,
 * and an entry named by another file first still gets its own text.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { acceptImportProposal, closeDb, eq, type Db } from '@canonry/db';
import {
	entity,
	entitySourceRef,
	proposal,
	proposalPlan,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { stripSecretsForPlayers } from '@canonry/lang';
import type { Embedder } from '@canonry/copilot';
import { ArchiveSourceReader } from './archive.js';
import { withoutPlot } from './test-driver.js';
import { GatewayDriver } from './gateway-driver.js';
import { InMemoryImageStore } from './images.js';
import { admitAndCreateImportJob, ImportJobRunner } from './job-runner.js';
import { createLexicalTrigramSimilarity } from './lexical-similarity.js';
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { fixedModelSelector, toolCallStep } from './playbooks/test-support.js';
import { InMemorySourceReader } from './sources.js';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';

const FIXTURE = fileURLToPath(
	new URL('../test/fixtures/kanka/campaign-export.zip', import.meta.url)
);
const DOCUMENTS = [
	'organisations/the-ashen-compact_5301.json',
	'characters/baron-corvain_5102.json',
	'characters/elenya-duskwalker_5101.json'
].map((sourcePath, at) => ({ id: `doc-${at + 1}`, sourcePath }));

const stubEmbed: Embedder = async (texts) => texts.map(() => [0, 0, 0]);

function proposes(
	documentId: string,
	entries: [type: string, name: string, summary: string, aliases?: string[]][],
	/** What the model says of the document's hidden passages, for one that has them. */
	hidden?: [type: string, name: string, summary: string, aliases?: string[]][]
) {
	const readings = hidden === undefined ? [entries] : [entries, hidden];
	return readings.flatMap((reading, pass) => [
		toolCallStep(
			reading.map(([type, name, summary, aliases = []], at) => ({
				id: `${documentId}-${pass}-${at}`,
				name: 'entity_propose',
				input: {
					localId: `e${pass}-${at}`,
					type,
					name,
					aliases,
					summary,
					sourceRef: { documentId },
					evidenceSpan: { start: 0, end: 10 },
					images: []
				}
			}))
		),
		toolCallStep([
			{
				id: `${documentId}-${pass}-done`,
				name: 'job_finish',
				input: { outcome: 'completed', summary: '' }
			}
		])
	]);
}

/** One entry as Kanka's export writes it (`ExportableTrait`, `Entity::export`). */
function kankaEntry(
	entityId: number,
	name: string,
	entry: string,
	more: { isPrivate?: boolean; posts?: object[] } = {}
): string {
	const isPrivate = more.isPrivate ? 1 : 0;
	return JSON.stringify({
		id: entityId,
		name,
		is_private: isPrivate,
		entity: {
			id: entityId,
			entity_id: entityId,
			type_id: 1,
			name,
			entry,
			is_private: isPrivate,
			relationships: [],
			posts: more.posts ?? []
		}
	});
}

describe('a Kanka export through the job', () => {
	let db: Db;
	let universeId: string;
	const userId = `kanka-${randomUUID()}`;

	beforeAll(async () => {
		db = openTestDb();
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
	});

	beforeEach(async () => {
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Kanka', slug: randomUUID(), kind: 'homebrew' })
			.returning();
		universeId = world!.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.ownerUserId, userId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	/** One job over `files`, whose model proposes what each document's list says, then every
	 * proposal accepted. */
	async function importAndAccept(
		playbookId: string,
		files: Record<string, string>,
		proposed: [path: string, entries: [name: string, summary: string, aliases?: string[]][]][],
		accept = true,
		order: 'as proposed' | 'ties first' = 'as proposed',
		/** The second reading of each document that hides something, by path. */
		hidden: Record<string, [name: string, summary: string, aliases?: string[]][]> = {}
	) {
		const playbook = await loadBuiltinPlaybook(playbookId);
		const documents = proposed.map(([sourcePath], at) => ({ id: `doc-${at + 1}`, sourcePath }));
		const admission = await admitAndCreateImportJob(db, {
			universeId,
			createdBy: userId,
			sourceType: playbookId,
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: '/tmp/export.zip',
			artefactBytes: 1,
			artefactSha256: createHash('sha256').update(randomUUID()).digest('hex'),
			documentCount: documents.length,
			budgetCredits: 1000,
			estimate: { documentCount: documents.length, estimatedMinutes: 1, estimatedCredits: 1 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		const asCharacters = (entries: [name: string, summary: string, aliases?: string[]][]) =>
			entries.map(([name, summary, aliases]): [string, string, string, string[]] => [
				'character',
				name,
				summary,
				aliases ?? []
			]);
		const model = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-cheap',
			doGenerate: proposed.flatMap(([path, entries], at) =>
				proposes(`doc-${at + 1}`, asCharacters(entries), hidden[path] && asCharacters(hidden[path]))
			)
		});
		const result = await new ImportJobRunner().run({
			db,
			driver: withoutPlot(
				new GatewayDriver({
					parallel: 1,
					gateway: (m) => m,
					models: fixedModelSelector(model)
				})
			),
			dbJobId: admission.jobId,
			universeId,
			sourceSystem: playbookId,
			userId,
			playbook,
			documents,
			sources: new InMemorySourceReader({ files }),
			images: new InMemoryImageStore(),
			budget: { maxCredits: 1000 },
			similarity: createLexicalTrigramSimilarity(),
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
			embedRelationLabel: stubEmbed,
			timeoutMs: 60_000
		});
		const rows = await db
			.select({
				id: proposal.id,
				kind: proposal.kind,
				patch: proposal.patch,
				evidence: proposal.evidence
			})
			.from(proposal)
			.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
			.where(eq(proposalPlan.importJobId, admission.jobId));
		if (accept) {
			// The database returns the rows in no order, and a GM accepts in any.
			const own = (row: (typeof rows)[number]) =>
				proposed.findIndex(
					([, entries]) => entries[0]![0] === (row.patch as { name: string }).name
				);
			const ordered = [...rows].sort((a, b) => (own(b) === -1 ? 0 : 1) - (own(a) === -1 ? 0 : 1));
			if (order === 'ties first') ordered.reverse();
			for (const row of ordered) {
				const { sourceRef, contentHash } = row.evidence as {
					sourceRef: { path: string; externalId?: string };
					contentHash: string;
				};
				await acceptImportProposal(db, {
					proposalId: row.id,
					decidedBy: userId,
					sourceSystem: playbookId,
					externalId: sourceRef.externalId ?? sourceRef.path,
					sourceUrl: null,
					contentHash,
					importJobId: admission.jobId
				});
			}
		}
		return { rows, documents: result.documents, model };
	}

	const entryNamed = async (name: string) =>
		(await db.select().from(entity).where(eq(entity.universeId, universeId))).filter(
			(row) => row.name === name
		);

	// The general rule, whatever the playbook: nothing a source keeps from players reaches the
	// open text of an entry that is already there.
	it('writes what a source keeps private into an entry only inside a GM note', async () => {
		await db.insert(entity).values(
			['Harrow', 'Mirel'].map((name) => ({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name,
				slug: name.toLowerCase(),
				body: `${name} keeps a stall at the market.`
			}))
		);

		const { rows: fromNote } = await importAndAccept(
			'obsidian',
			{
				'Harrow.md': '# Harrow\n\nHarrow sells rope.\n\n:::secret\nHarrow poisoned the well.\n:::\n'
			},
			[['Harrow.md', [['Harrow', 'Harrow sells rope.']]]],
			false,
			'as proposed',
			{ 'Harrow.md': [['Harrow', 'Harrow poisoned the well.']] }
		);
		const { rows: fromKanka } = await importAndAccept(
			'kanka',
			{
				'characters/mirel_9001.json': kankaEntry(
					9001,
					'Mirel',
					'<p>:::</p><p>Mirel spies for the baron.</p>',
					{ isPrivate: true }
				)
			},
			[['characters/mirel_9001.json', [['Mirel', 'Mirel spies for the baron.']]]],
			false
		);

		for (const [row, secret] of [
			[fromNote[0]!, 'poisoned'],
			[fromKanka[0]!, 'spies']
		] as const) {
			expect(row.kind).toBe('update');
			const after = (row.patch as { after: string }).after;
			expect(after).toContain(secret);
			expect(stripSecretsForPlayers(after)).not.toContain(secret);
		}
	});

	it('keeps what an entry says and adds the private source after it', async () => {
		await db.insert(entity).values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.character,
			name: 'Harrow',
			slug: 'harrow',
			body: 'Harrow keeps a stall at the market.'
		});

		const { rows } = await importAndAccept(
			'obsidian',
			{
				// Written on Windows, and private as a whole.
				'Harrow.md':
					'---\r\nvisibility: gm_only\r\n---\r\n\r\n# Harrow\r\n\r\nHarrow, the Pale Widow, poisoned the well.\r\n'
			},
			[['Harrow.md', [['Harrow', 'Harrow, the Pale Widow, poisoned the well.']]]]
		);
		expect(rows).toHaveLength(1);
		const [harrow] = await entryNamed('Harrow');
		expect(harrow!.body.startsWith('Harrow keeps a stall at the market.\n\n:::gmnote\n')).toBe(
			true
		);
		expect(stripSecretsForPlayers(harrow!.body)).not.toContain('poisoned');
	});

	// LOR-1988: the open text is read without what it hides, so it arrives open.
	it('writes the open text in the open and what a passage hides in a GM note', async () => {
		const { rows, model } = await importAndAccept(
			'obsidian',
			{
				'Harrow.md': '# Harrow\n\nHarrow sells rope.\n\n:::secret\nHarrow poisoned the well.\n:::\n'
			},
			[['Harrow.md', [['Harrow', 'Harrow sells rope.']]]],
			false,
			'as proposed',
			{
				'Harrow.md': [
					['Harrow', 'Harrow poisoned the well.'],
					['The Drowned Man', 'He drank from it.']
				]
			}
		);
		const patch = (name: string) =>
			rows.find((row) => (row.patch as { name: string }).name === name)!.patch as {
				body: string;
				visibility?: string;
			};
		expect(stripSecretsForPlayers(patch('Harrow').body)).toBe('Harrow sells rope.');
		expect(patch('Harrow').body).toContain('poisoned');
		expect(patch('Harrow')).not.toHaveProperty('visibility');
		// Only the hidden passages name him, so he is the GM's alone.
		expect(patch('The Drowned Man')).toMatchObject({ visibility: 'gm_only' });
		expect(rows).toHaveLength(2);
		// The first reading never held the hidden passage, so nothing open can come from it.
		const firstReading = model.doGenerateCalls.slice(0, 2);
		expect(JSON.stringify(firstReading.map((call) => call.prompt.slice(1)))).not.toContain(
			'poisoned'
		);
	});

	// The page a preview import put wholly in a GM note: two ordinary sentences and a comment the
	// model said nothing about.
	it('keeps the comment of a page on its own entry, whatever the model says of it', async () => {
		const open = 'La torre guarda il porto. Di notte Ilda tiene acceso il fuoco.';
		const { rows } = await importAndAccept(
			'obsidian',
			{ 'Torre del Faro.md': `${open}\n\n%% GM: il fuoco chiama i contrabbandieri. %%\n` },
			[['Torre del Faro.md', [['Torre del Faro', open]]]],
			false,
			'as proposed',
			{ 'Torre del Faro.md': [] }
		);
		const { body } = rows[0]!.patch as { body: string };
		expect(stripSecretsForPlayers(body)).toBe(open);
		expect(body).toContain(':::gmnote\nGM: il fuoco chiama i contrabbandieri.\n:::');
	});

	const HIDDEN_PAGE = 'Rumours.md';
	const TWO_PAGES = {
		[HIDDEN_PAGE]: 'Rumours at the quay.\n\n%% Harrow is the Black Fox. %%\n',
		'Harrow.md': 'Harrow sells rope.\n'
	};
	const OPENLY: [string, [string, string][]] = ['Harrow.md', [['Harrow', 'Harrow sells rope.']]];
	it.each([
		['the hidden page', [[HIDDEN_PAGE, []], OPENLY]],
		['the open page', [OPENLY, [HIDDEN_PAGE, []]]]
	] as [string, Parameters<typeof importAndAccept>[2]][])(
		'puts no hidden name on an open entry, %s read first',
		async (_, pages) => {
			const { rows } = await importAndAccept('obsidian', TWO_PAGES, pages, false, 'as proposed', {
				[HIDDEN_PAGE]: [['Harrow', 'Harrow is the Black Fox.', ['the Black Fox']]]
			});

			expect(rows).toHaveLength(1);
			const patch = rows[0]!.patch as { body: string; aliases: unknown[]; visibility?: string };
			expect(patch).not.toHaveProperty('visibility');
			expect(patch.aliases).toEqual([]);
			expect(stripSecretsForPlayers(patch.body)).toBe('Harrow sells rope.');
			expect(patch.body).toContain('Black Fox');
		}
	);

	// The model says nothing of the comment, and the new open line may not replace the entry's text.
	it('adds what a page hides to an entry whose text it may not replace', async () => {
		await db.insert(entity).values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.character,
			name: 'Harrow',
			slug: 'harrow',
			body: 'Harrow keeps a stall at the market and owes the ferryman for three winters.'
		});

		const { rows } = await importAndAccept(
			'obsidian',
			{ 'Harrow.md': 'Harrow sells rope.\n\n%% She poisoned the well. %%\n' },
			[['Harrow.md', [['Harrow', 'Harrow sells rope.']]]],
			false,
			'as proposed',
			{ 'Harrow.md': [] }
		);

		expect(rows[0]!.patch).toMatchObject({
			after:
				'Harrow keeps a stall at the market and owes the ferryman for three winters.\n\n' +
				':::gmnote\nShe poisoned the well.\n:::'
		});
	});

	it('gives an open entry no name its source keeps private', async () => {
		await db.insert(entity).values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.character,
			name: 'Harrow',
			slug: 'harrow',
			body: 'Harrow keeps a stall at the market.'
		});

		await importAndAccept(
			'obsidian',
			{
				'Harrow.md':
					'# Harrow\n\nHarrow, called Ropey, sells rope.\n\n<!-- Harrow is the Pale Widow. -->\n'
			},
			[['Harrow.md', [['Harrow', 'Harrow, called Ropey, sells rope.', ['Ropey']]]]],
			true,
			'as proposed',
			{ 'Harrow.md': [['Harrow', 'Harrow is the Pale Widow.', ['the Pale Widow']]] }
		);
		const [harrow] = await entryNamed('Harrow');
		expect(harrow!.aliases.map((alias) => alias.text)).toEqual(['Ropey']);
		expect(stripSecretsForPlayers(harrow!.body)).not.toContain('Widow');
	});

	it.each(['Harrow', 'Harrow.mdx'])(
		'keeps what a comment hides from players in the text file %s',
		async (path) => {
			await db.insert(entity).values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Harrow',
				slug: 'harrow',
				body: 'Harrow keeps a stall at the market.'
			});

			await importAndAccept(
				'generic',
				{ [path]: 'Harrow sells rope.\n\n<!-- Harrow is the Pale Widow. -->\n' },
				[[path, [['Harrow', 'Harrow sells rope.']]]],
				true,
				'as proposed',
				{ [path]: [['Harrow', 'Harrow is the Pale Widow.', ['the Pale Widow']]] }
			);
			const [harrow] = await entryNamed('Harrow');
			expect(harrow!.aliases).toEqual([]);
			expect(stripSecretsForPlayers(harrow!.body)).not.toContain('Widow');
		}
	);

	it("leaves a note's record on the entry renamed since, when another has its old name", async () => {
		const run = (words: string) =>
			importAndAccept('obsidian', { 'Aldric.md': `# Aldric\n\n${words}\n` }, [
				['Aldric.md', [['Aldric', words]]]
			]);
		await run('Aldric keeps the north gate.');
		const [first] = await entryNamed('Aldric');
		await db
			.update(entity)
			.set({ name: 'Aldric the Elder', slug: 'aldric-the-elder' })
			.where(eq(entity.id, first!.id));
		await db.insert(entity).values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.character,
			name: 'Aldric',
			slug: 'aldric',
			body: 'Aldric the younger sweeps the yard.'
		});

		const second = await run('Aldric keeps the north gate and its keys.');

		expect(second.rows).not.toHaveLength(0);
		const refs = await db
			.select({ entityId: entitySourceRef.entityId })
			.from(entitySourceRef)
			.where(eq(entitySourceRef.universeId, universeId));
		expect(refs).toEqual([{ entityId: first!.id }]);
	});

	it('takes no comment of an HTML export for something the source keeps private', async () => {
		await db.insert(entity).values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.character,
			name: 'Harrow',
			slug: 'harrow',
			body: 'Harrow keeps a stall at the market.'
		});

		await importAndAccept(
			'generic',
			{ 'Harrow.htm': '<h1>Harrow</h1>\n<p>Harrow sells rope.</p>\n<!-- page footer -->\n' },
			[['Harrow.htm', [['Harrow', 'Harrow sells rope.', ['Ropey']]]]]
		);
		const [harrow] = await entryNamed('Harrow');
		expect(harrow!.aliases.map((alias) => alias.text)).toEqual(['Ropey']);
	});

	it('keeps a name for the GM alone when any entry by that name is private', async () => {
		const { rows } = await importAndAccept(
			'kanka',
			{
				'characters/sella_9101.json': kankaEntry(9101, 'Sella', '<p>Sella mends nets.</p>'),
				'characters/sella_9102.json': kankaEntry(9102, 'Sella', '<p>Sella drowned the heir.</p>', {
					isPrivate: true
				}),
				'characters/bram_9103.json': kankaEntry(9103, 'Bram', '<p>Bram saw Sella at the quay.</p>')
			},
			[['characters/bram_9103.json', [['Sella', 'Sella was seen at the quay.']]]],
			false
		);
		expect(rows[0]!.patch).toMatchObject({ visibility: 'gm_only' });
	});

	it.each(['as proposed', 'ties first'] as const)(
		'reads an entry again when only what it hides has changed, and follows a rename (accepted %s)',
		async (order) => {
			const file = (name: string, secret: string) => ({
				[`characters/${name.toLowerCase().replaceAll(' ', '-')}_9201.json`]: kankaEntry(
					9201,
					name,
					'<p>Ilse tends the lamp.</p>',
					{
						posts: [{ id: 1, name: 'Note', entry: `<p>:::</p><p>${secret}</p>`, is_private: 1 }]
					}
				)
			});
			const run = (name: string, secret: string) => {
				const files = file(name, secret);
				const [path] = Object.keys(files);
				// An entry with ties is read as more than one entry: its own and the tie's.
				return importAndAccept(
					'kanka',
					files,
					[
						[
							path!,
							[
								[name, 'Ilse tends the lamp.'],
								['Warden', 'Ilse tends the lamp.']
							]
						]
					],
					true,
					order
				);
			};

			await run('Ilse', 'She owes the baron.');
			// A line of the hidden post that would end the GM note does not.
			const [made] = await entryNamed('Ilse');
			expect(made!.body).toContain('She owes the baron.');
			expect(stripSecretsForPlayers(made!.body)).not.toContain('baron');
			const changed = await run('Ilse', 'She owes the baron twice.');
			expect(changed.documents.map((d) => d.status)).not.toContain('skipped_unchanged');

			const renamed = await run('Ilse Marr', 'She owes the baron twice.');
			expect(renamed.rows.map((row) => row.kind)).not.toContain('create');
			expect(await entryNamed('Ilse')).toHaveLength(0);
			expect(await entryNamed('Ilse Marr')).toHaveLength(1);
		}
	);

	it('proposes private entries for the GM and private parts in a GM note', async () => {
		const playbook = await loadBuiltinPlaybook('kanka');
		const admission = await admitAndCreateImportJob(db, {
			universeId,
			createdBy: userId,
			sourceType: 'kanka',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: '/tmp/kanka.zip',
			artefactBytes: 1,
			artefactSha256: createHash('sha256').update('kanka').digest('hex'),
			documentCount: DOCUMENTS.length,
			budgetCredits: 1000,
			estimate: { documentCount: DOCUMENTS.length, estimatedMinutes: 1, estimatedCredits: 1 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		const model = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-cheap',
			doGenerate: [
				...proposes('doc-1', [
					['faction', 'The Ashen Compact', 'A loose band of smugglers.'],
					['character', 'Baron Corvain', 'Pays the smugglers.']
				]),
				...proposes('doc-2', [['character', 'Baron Corvain', 'A noble who bankrolls smugglers.']]),
				...proposes('doc-3', [
					['character', 'Elenya Duskwalker', 'A ranger who has patrolled for a decade.']
				])
			]
		});
		const result = await new ImportJobRunner().run({
			db,
			driver: withoutPlot(
				new GatewayDriver({
					parallel: 1,
					gateway: (m) => m,
					models: fixedModelSelector(model)
				})
			),
			dbJobId: admission.jobId,
			universeId,
			sourceSystem: 'kanka',
			userId,
			playbook,
			documents: DOCUMENTS,
			sources: ArchiveSourceReader.open(readFileSync(FIXTURE)),
			images: new InMemoryImageStore(),
			budget: { maxCredits: 1000 },
			similarity: createLexicalTrigramSimilarity(),
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
			embedRelationLabel: stubEmbed,
			timeoutMs: 60_000
		});
		expect(result.finalStatus).toBe('finished');

		const rows = await db.select().from(proposal).where(eq(proposal.universeId, universeId));
		const files = ArchiveSourceReader.open(readFileSync(FIXTURE));
		for (const row of rows) {
			const { sourceRef, evidenceSpan } = row.evidence as {
				sourceRef: { path: string };
				evidenceSpan: { end: number };
			};
			expect(evidenceSpan.end).toBeLessThanOrEqual(
				(await files.read(sourceRef.path)).content.length
			);
		}
		for (const row of rows) {
			await acceptImportProposal(db, {
				proposalId: row.id,
				decidedBy: userId,
				sourceSystem: 'kanka',
				externalId: null,
				sourceUrl: null,
				contentHash: '',
				importJobId: admission.jobId
			});
		}
		const made = new Map(
			(await db.select().from(entity).where(eq(entity.universeId, universeId))).map((row) => [
				row.name,
				row
			])
		);
		expect([...made.keys()].sort()).toEqual([
			'Baron Corvain',
			'Elenya Duskwalker',
			'The Ashen Compact'
		]);
		// Named first by the compact's file, which is public; its own file is private.
		expect(made.get('Baron Corvain')).toMatchObject({
			visibility: 'gm_only',
			body: 'A noble who bankrolls smugglers.'
		});
		expect(made.get('The Ashen Compact')).toMatchObject({
			visibility: 'revealable',
			body: 'A loose band of smugglers.\n\n:::gmnote\nHas member: Baron Corvain (character, Paymaster)\n:::'
		});
		const elenya = made.get('Elenya Duskwalker')!.body;
		expect(elenya.startsWith('A ranger who has patrolled for a decade.\n\n:::gmnote\n')).toBe(true);
		expect(elenya).toContain("Elenya is the baron's daughter.");
	});
});
