/**
 * LOR-2078 through the whole engine: no import leaves one name answering to two entries,
 * whichever of the name and the alias arrives first.
 *
 * The scorer finds nothing alike, so only the names decide: no embedding is wanted or paid for.
 * The database is the shared one `test-global-setup.ts` owns; every test has its own world.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import {
	acceptImportProposal,
	acceptSameAs,
	and,
	closeDb,
	deleteEntry,
	eq,
	rejectProposal,
	type Db
} from '@canonry/db';
import {
	entity,
	operationPrice,
	proposal as proposalTable,
	universe,
	user,
	SHIPPED_ENTITY_KIND_ID
} from '@canonry/db/schema';
import { importRationaleOf, type Embedder } from '@canonry/copilot';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';
import { GatewayDriver, type ImportModel } from './gateway-driver.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { InMemorySourceReader } from './sources.js';
import { InMemoryImageStore } from './images.js';
import { admitAndCreateImportJob, ImportJobRunner } from './job-runner.js';
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';

const embed: Embedder = async (texts) => texts.map(() => [0, 0, 0]);

interface Named {
	type: 'character' | 'place';
	name: string;
	aliases?: string[];
}

/** One page, by its file's name, and the entries the model reads in it. */
interface Page {
	path: string;
	entries: Named[];
	/** What the page says besides, which changes it for a later import. */
	more?: string;
	/** A passage players never see, the only place the page says `entries`' aliases. */
	secret?: string;
}

const textOf = (page: Page) =>
	page.entries
		.map(
			(e) =>
				`${[e.name, ...(page.secret ? [] : (e.aliases ?? []))].join(', also known as ')} keeps the harbour ledger of Port Verity.`
		)
		.join('\n\n') + `\n${page.more ?? ''}${page.secret ? `\n\n%%${page.secret}%%\n` : ''}`;

/** A model that reads each page, proposes what it names and finishes. It answers from the
 * conversation it is in, so pages can be read beside each other. */
function scripted(pages: Page[]) {
	const scripts = pages.map((page, at) => [
		{ name: 'source_read', input: { path: page.path } },
		...page.entries.map((entry, index) => ({
			name: 'entity_propose',
			input: {
				localId: `e${index}`,
				type: entry.type,
				name: entry.name,
				aliases: entry.aliases ?? [],
				summary: `${entry.name} keeps the harbour ledger of Port Verity.`,
				sourceRef: { documentId: `doc-${at}` },
				evidenceSpan: { start: 0, end: 20 },
				images: []
			}
		})),
		{ name: 'job_finish', input: { outcome: 'completed', summary: '' } },
		// A page with a hidden passage is read a second time, for what only it says.
		...(page.secret ? [{ name: 'job_finish', input: { outcome: 'completed', summary: '' } }] : [])
	]);
	let calls = 0;
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async ({ prompt }) => {
			const at = Number(/document with id \\?"doc-(\d+)/.exec(JSON.stringify(prompt))![1]);
			const done = prompt
				.filter((message) => message.role === 'tool')
				.reduce((sum, message) => sum + message.content.length, 0);
			const call = scripts[at]![done]!;
			return {
				content: [
					{
						type: 'tool-call' as const,
						toolCallId: `c${calls++}`,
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

const cairnmouth: Named = { type: 'place', name: 'Cairnmouth', aliases: ['mother sennah'] };
const sennah: Named = { type: 'character', name: 'Mother Sennah' };

describe('LOR-2078: an alias that is another entry’s name', () => {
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
		const userId = `i2078-${randomUUID().slice(0, 8)}`;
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

	async function importPages(
		at: { universeId: string; userId: string },
		pages: Page[],
		parallel = 1
	) {
		const playbook = await loadBuiltinPlaybook('obsidian');
		const files = Object.fromEntries(pages.map((page) => [page.path, textOf(page)]));
		const documents = pages.map((page, i) => ({ id: `doc-${i}`, sourcePath: page.path }));
		const model: ImportModel = {
			languageModel: scripted(pages),
			provider: 'test',
			modelId: 'test-cheap',
			params: { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 }
		};
		const admission = await admitAndCreateImportJob(db, {
			universeId: at.universeId,
			createdBy: at.userId,
			sourceType: 'obsidian',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: '/tmp/pages.zip',
			artefactBytes: 1024,
			artefactSha256: createHash('sha256').update(JSON.stringify(files)).digest('hex'),
			documentCount: documents.length,
			budgetCredits: 1000,
			estimate: { documentCount: documents.length, estimatedMinutes: 1, estimatedCredits: 10 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		await new ImportJobRunner().run({
			db,
			driver: new GatewayDriver({
				parallel,
				gateway: (inner) => inner,
				models: { resolve: async () => model }
			}),
			dbJobId: admission.jobId,
			universeId: at.universeId,
			sourceSystem: 'obsidian',
			userId: at.userId,
			playbook,
			documents,
			sources: new InMemorySourceReader({ files }),
			images: new InMemoryImageStore(),
			budget: { maxCredits: 1000 },
			similarity: () => 0.1,
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
			embedRelationLabel: embed,
			timeoutMs: 60_000
		});
		return admission.jobId;
	}

	const cardsOf = async (universeId: string) =>
		(await db.select().from(proposalTable).where(eq(proposalTable.universeId, universeId))).map(
			(row) => ({
				...row,
				name: (row.patch as { name?: string }).name,
				aliases: (row.patch as { aliases?: string[] }).aliases ?? []
			})
		);

	const cardNamed = async (universeId: string, name: string) =>
		(await cardsOf(universeId)).find((card) => card.name === name)!;

	const canonOf = async (universeId: string) =>
		Object.fromEntries(
			(await db.select().from(entity).where(eq(entity.universeId, universeId))).map((row) => [
				row.name,
				row.aliases.map((alias) => alias.text)
			])
		);

	const accept = (jobId: string, proposalId: string) =>
		acceptImportProposal(db, {
			proposalId,
			importJobId: jobId,
			sourceSystem: 'obsidian',
			externalId: `${proposalId}.md`,
			sourceUrl: null,
			contentHash: 'h'
		});

	const inCanon = (
		at: { universeId: string },
		name: string,
		aliases: string[] = [],
		body = `${name} keeps the harbour ledger of Port Verity.`
	) =>
		db.insert(entity).values({
			universeId: at.universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			name,
			slug: name.toLowerCase().replaceAll(' ', '-'),
			aliases: aliases.map((text) => ({ text, language: null })),
			body
		});

	const expectLeftOff = (
		card: { aliases: string[]; evidence: unknown },
		alias: string,
		name: string
	) => {
		expect(card.aliases).toEqual([]);
		expect(importRationaleOf(card.evidence, 'en')).toContain(
			`"${alias}" was not added as another name: another entry was called "${name}".`
		);
	};

	it.each([
		['the name arrives first', [sennah], [cairnmouth]],
		['the alias arrives first', [cairnmouth], [sennah]]
	])('leaves the alias off the card, and says so, when %s', async (_, first, second) => {
		const at = await world();
		await importPages(at, [
			{ path: 'one.md', entries: first },
			{ path: 'two.md', entries: second }
		]);

		expectLeftOff(await cardNamed(at.universeId, 'Cairnmouth'), 'mother sennah', 'Mother Sennah');
	});

	it('does so for two pages read beside each other, a name compared without its article', async () => {
		const at = await world();
		await importPages(
			at,
			[
				{ path: 'one.md', entries: [{ ...cairnmouth, aliases: ['Molo Vecchio'] }] },
				{ path: 'two.md', entries: [{ type: 'character', name: 'Il Molo Vecchio' }] }
			],
			2
		);

		expectLeftOff(await cardNamed(at.universeId, 'Cairnmouth'), 'Molo Vecchio', 'Il Molo Vecchio');
	});

	it('takes it off the card an earlier import left undecided', async () => {
		const at = await world();
		await importPages(at, [{ path: 'one.md', entries: [cairnmouth] }]);
		expect((await cardNamed(at.universeId, 'Cairnmouth')).aliases).toEqual(['mother sennah']);

		await importPages(at, [{ path: 'two.md', entries: [sennah] }]);

		expectLeftOff(await cardNamed(at.universeId, 'Cairnmouth'), 'mother sennah', 'Mother Sennah');
	});

	it('leaves it off a new card when the world already has an entry of that name', async () => {
		const at = await world();
		await inCanon(at, 'Mother Sennah');
		await importPages(at, [{ path: 'one.md', entries: [cairnmouth] }]);

		expectLeftOff(await cardNamed(at.universeId, 'Cairnmouth'), 'mother sennah', 'Mother Sennah');
	});

	it.each([
		['the alias’s card', ['Cairnmouth', 'Mother Sennah']],
		['the name’s card', ['Mother Sennah', 'Cairnmouth']]
	])('writes no alias of another entry when %s is accepted first', async (_, order) => {
		const at = await world();
		const jobId = await importPages(at, [
			{ path: 'one.md', entries: [cairnmouth] },
			{ path: 'two.md', entries: [sennah] }
		]);

		for (const name of order) await accept(jobId, (await cardNamed(at.universeId, name)).id);

		expect(await canonOf(at.universeId)).toEqual({ Cairnmouth: [], 'Mother Sennah': [] });
	});

	it('checks again at accept, against the world as it is then', async () => {
		const at = await world();
		const jobId = await importPages(at, [{ path: 'one.md', entries: [cairnmouth] }]);
		await inCanon(at, 'Mother Sennah');

		const card = await cardNamed(at.universeId, 'Cairnmouth');
		await accept(jobId, card.id);

		expect((await canonOf(at.universeId)).Cairnmouth).toEqual([]);
		const accepted = await cardNamed(at.universeId, 'Cairnmouth');
		expect(importRationaleOf(accepted.evidence, 'en')).toContain('"mother sennah" was not added');
	});

	it('keeps what the GM gave an entry, and withdraws an update that only added the name', async () => {
		const at = await world();
		await inCanon(at, 'Cairnmouth', ['the Old Wharf']);
		await inCanon(at, 'The Old Wharf');
		await importPages(at, [{ path: 'one.md', entries: [cairnmouth] }]);
		const [update] = await cardsOf(at.universeId);
		expect(update).toMatchObject({ kind: 'update', outcome: 'pending' });
		expect(update!.aliases).toContain('mother sennah');

		await importPages(at, [{ path: 'two.md', entries: [sennah] }]);

		const cards = await cardsOf(at.universeId);
		expect(cards.find((card) => card.id === update!.id)).toMatchObject({
			outcome: 'superseded',
			rejectReason: 'name_taken'
		});
		expect((await canonOf(at.universeId)).Cairnmouth).toEqual(['the Old Wharf']);
	});

	const updateOf = async (universeId: string) =>
		(await cardsOf(universeId)).find((card) => card.kind === 'update')!;

	const typedOn = (universeId: string, name: string, change: Partial<typeof entity.$inferInsert>) =>
		db
			.update(entity)
			.set(change)
			.where(and(eq(entity.universeId, universeId), eq(entity.name, name)));

	it('never takes from an entry a name the GM typed, when the page changes', async () => {
		const at = await world();
		await inCanon(at, 'Cairnmouth', [], 'A town on the marsh road.');
		await importPages(at, [{ path: 'one.md', entries: [cairnmouth] }]);
		await importPages(at, [{ path: 'two.md', entries: [sennah] }]);
		expect((await updateOf(at.universeId)).aliases).toEqual([]);
		await typedOn(at.universeId, 'Cairnmouth', {
			aliases: [{ text: 'mother sennah', language: null }]
		});

		const jobId = await importPages(at, [
			{ path: 'one.md', entries: [cairnmouth], more: 'The tide is high.' }
		]);
		const update = await updateOf(at.universeId);
		await accept(jobId, update.id);

		expect((await canonOf(at.universeId)).Cairnmouth).toEqual(['mother sennah']);
		expect(importRationaleOf((await updateOf(at.universeId)).evidence, 'en')).not.toContain(
			'was not added'
		);
	});

	it('never takes it either when the page is first read after the GM typed it', async () => {
		const at = await world();
		await inCanon(at, 'Cairnmouth', ['mother sennah'], 'A town on the marsh road.');
		await importPages(at, [{ path: 'two.md', entries: [sennah] }]);
		const jobId = await importPages(at, [{ path: 'one.md', entries: [cairnmouth] }]);

		await accept(jobId, (await updateOf(at.universeId)).id);

		expect((await canonOf(at.universeId)).Cairnmouth).toEqual(['mother sennah']);
	});

	it('drops the line when the GM says the two cards are one, whatever the case', async () => {
		const at = await world();
		const jobId = await importPages(at, [
			{
				path: 'one.md',
				entries: [{ type: 'place', name: 'The Old Inn', aliases: ['the gilded rat'] }]
			},
			{ path: 'two.md', entries: [{ type: 'place', name: 'The Gilded Rat' }] }
		]);
		const old = await cardNamed(at.universeId, 'The Old Inn');
		const rat = await cardNamed(at.universeId, 'The Gilded Rat');

		await acceptSameAs(db, {
			proposalId: rat.id,
			importJobId: jobId,
			sourceSystem: 'obsidian',
			externalId: 'two.md',
			sourceUrl: null,
			contentHash: 'h',
			universeId: at.universeId,
			sameAsId: old.id
		});

		const joined = await cardNamed(at.universeId, 'The Old Inn');
		expect(joined.aliases).toEqual(['The Gilded Rat']);
		expect(importRationaleOf(joined.evidence, 'en')).not.toContain('was not added');
	});

	const reject = (universeId: string, proposalId: string) =>
		rejectProposal(db, { universeId, proposalId });

	it('gives the name back to the waiting card when the card that took it is rejected', async () => {
		const at = await world();
		await importPages(at, [
			{ path: 'one.md', entries: [cairnmouth] },
			{ path: 'two.md', entries: [sennah] }
		]);

		await reject(at.universeId, (await cardNamed(at.universeId, 'Mother Sennah')).id);

		const card = await cardNamed(at.universeId, 'Cairnmouth');
		expect(card.aliases).toEqual(['mother sennah']);
		expect(importRationaleOf(card.evidence, 'en')).not.toContain('was not added');
	});

	it('keeps it off while another entry still has it', async () => {
		const at = await world();
		await importPages(at, [
			{ path: 'one.md', entries: [cairnmouth] },
			{ path: 'two.md', entries: [sennah] }
		]);
		await inCanon(at, 'Mother Sennah');

		await reject(at.universeId, (await cardNamed(at.universeId, 'Mother Sennah')).id);

		expectLeftOff(await cardNamed(at.universeId, 'Cairnmouth'), 'mother sennah', 'Mother Sennah');
	});

	it('brings a withdrawn update back when the card that took its name is rejected', async () => {
		const at = await world();
		await inCanon(at, 'Cairnmouth');
		await importPages(at, [{ path: 'one.md', entries: [cairnmouth] }]);
		await importPages(at, [{ path: 'two.md', entries: [sennah] }]);
		expect(await updateOf(at.universeId)).toMatchObject({ outcome: 'superseded' });

		await reject(at.universeId, (await cardNamed(at.universeId, 'Mother Sennah')).id);

		expect(await updateOf(at.universeId)).toMatchObject({
			outcome: 'pending',
			rejectReason: null,
			aliases: ['mother sennah']
		});
	});

	it('withdraws an update a changed page leaves with nothing to add', async () => {
		const at = await world();
		await inCanon(at, 'Cairnmouth', [], 'A town on the marsh road.');
		await inCanon(at, 'Mother Sennah');
		await importPages(at, [{ path: 'one.md', entries: [cairnmouth] }]);
		// The other entry is renamed, and the GM writes on the entry what the page says of it.
		await typedOn(at.universeId, 'Mother Sennah', { name: 'Old Sennah' });
		await typedOn(at.universeId, 'Cairnmouth', {
			body: 'Cairnmouth keeps the harbour ledger of Port Verity.'
		});

		await importPages(at, [{ path: 'one.md', entries: [cairnmouth], more: 'The tide is high.' }]);

		expect(await updateOf(at.universeId)).toMatchObject({
			outcome: 'superseded',
			rejectReason: 'name_taken'
		});
	});

	const rejectSennah = async (universeId: string) =>
		reject(universeId, (await cardNamed(universeId, 'Mother Sennah')).id);

	/** An update of Cairnmouth that only added the name, withdrawn for the card that has it. */
	async function withdrawnUpdate() {
		const at = await world();
		await inCanon(at, 'Cairnmouth');
		await importPages(at, [{ path: 'one.md', entries: [cairnmouth] }]);
		await importPages(at, [{ path: 'two.md', entries: [sennah] }]);
		return at;
	}

	it('does not bring back an update whose entry is gone', async () => {
		const at = await withdrawnUpdate();
		const update = await updateOf(at.universeId);
		await deleteEntry(db, { universeId: at.universeId, entityId: update.targetEntityId! });

		await rejectSennah(at.universeId);

		expect(await updateOf(at.universeId)).toMatchObject({ outcome: 'superseded' });
	});

	it('does not bring back an update the GM has left nothing to add to', async () => {
		const at = await withdrawnUpdate();
		await typedOn(at.universeId, 'Cairnmouth', {
			aliases: [{ text: 'Mother Sennah', language: null }]
		});

		await rejectSennah(at.universeId);

		expect(await updateOf(at.universeId)).toMatchObject({ outcome: 'superseded' });
	});

	it('does not bring back an update whose page has changed since', async () => {
		const at = await withdrawnUpdate();
		await importPages(at, [
			{ path: 'one.md', entries: [{ type: 'place', name: 'Cairnmouth' }], more: 'Renamed.' }
		]);

		await rejectSennah(at.universeId);

		expect(await updateOf(at.universeId)).toMatchObject({ outcome: 'superseded' });
	});

	it('never gives an open card a name only a hidden passage says', async () => {
		const at = await world();
		await importPages(at, [
			{ path: 'one.md', entries: [cairnmouth], secret: 'Its old name was mother sennah.' },
			{ path: 'two.md', entries: [sennah] }
		]);

		await rejectSennah(at.universeId);

		expect((await cardNamed(at.universeId, 'Cairnmouth')).aliases).toEqual([]);
	});

	it.each([
		['no longer says it', { entries: [{ type: 'place' as const, name: 'Cairnmouth' }] }],
		['says it only in secret', { entries: [cairnmouth], secret: 'It was mother sennah.' }]
	])('does not give a card back a name its page %s', async (_, changed) => {
		const at = await world();
		await importPages(at, [{ path: 'one.md', entries: [cairnmouth] }]);
		await importPages(at, [{ path: 'two.md', entries: [sennah] }]);
		await importPages(at, [{ path: 'one.md', ...changed }]);

		await rejectSennah(at.universeId);

		expect((await cardNamed(at.universeId, 'Cairnmouth')).aliases).toEqual([]);
	});
});
