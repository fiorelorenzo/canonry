/**
 * LOR-2085: an import points at the sentences that give a plot away and hides none of them: the
 * card marks them, the GM may keep them back, and an accepted one is marked again before a reveal.
 */
import { OwnKeyError } from '@canonry/ai';
import { stripSecretsForPlayers } from '@canonry/lang';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { strToU8, zipSync } from 'fflate';
import {
	acceptSameAs,
	cardPlot,
	closeDb,
	eq,
	plotMarks,
	PlotNotKeptError,
	ProposalChangedError,
	publicEntityBySlug,
	revealEntityLive,
	settlePlot,
	type Db
} from '@canonry/db';
import {
	entity,
	importJob,
	operationPrice,
	proposal as proposalTable,
	proposalPlan,
	universe,
	user
} from '@canonry/db/schema';
import type { Embedder } from '@canonry/copilot';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';
import { GatewayDriver } from './gateway-driver.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { ArchiveSourceReader } from './archive.js';
import { documentsForPlaybook } from './documents.js';
import { InMemoryImageStore } from './images.js';
import { acceptImportProposal, admitAndCreateImportJob, ImportJobRunner } from './job-runner.js';
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';

const embed: Embedder = async (texts) => texts.map(() => [0, 0, 0]);
const usage = {
	inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
	outputTokens: { total: 5, text: 5, reasoning: undefined }
};
const answer = (value: unknown) => ({
	content: [{ type: 'text' as const, text: JSON.stringify(value) }],
	finishReason: { unified: 'stop' as const, raw: undefined },
	usage,
	warnings: []
});

interface Page {
	path: string;
	text: string;
	/** What the model writes of the page's own entry, where it proposes one. */
	entry?: { name: string; summary: string };
}

/** Which sentences the model says give the plot away: those matching, or a failed call. */
type Plot = RegExp | Error | null;

/** Reads each page, proposes its entry and finishes; says every candidate of another page is new;
 * and answers what gives the plot away with `plot`. */
function model(
	pages: (Page & { id: string })[],
	plot: Plot,
	asking?: () => Promise<unknown>,
	onStatements?: () => Promise<unknown>
) {
	const steps = pages.flatMap((page) => [
		{ name: 'source_read', input: { path: page.path } },
		...(page.entry
			? [
					{
						name: 'entity_propose',
						input: {
							localId: 'e1',
							type: 'character',
							aliases: [],
							...page.entry,
							sourceRef: { documentId: page.id },
							evidenceSpan: { start: 0, end: 5 }
						}
					}
				]
			: []),
		{ name: 'job_finish', input: { outcome: 'completed', summary: '' } }
	]);
	let index = 0;
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async ({ prompt, responseFormat }) => {
			if (responseFormat?.type === 'json') {
				const question = prompt
					.flatMap((message) =>
						message.role === 'user'
							? message.content.flatMap((part) => (part.type === 'text' ? [part.text] : []))
							: []
					)
					.join('\n');
				const statements = [...question.matchAll(/^ENTRY (\d+):[\s\S]*?^CANDIDATES: (.*)$/gm)];
				if (statements.length > 0) {
					await onStatements?.();
					return answer({
						entries: statements.map(([, entry, list]) => ({
							entry: Number(entry),
							sentences: list!.split(', ').map(Number)
						}))
					});
				}
				await asking?.();
				if (plot instanceof Error) throw plot;
				return answer({
					sentences: [...question.matchAll(/^(\d+)\. (.*)$/gm)].flatMap(([, number, text]) =>
						plot?.test(text!) ? [{ hidden: 'who is served', number: Number(number) }] : []
					)
				});
			}
			// A page with a hidden passage is asked about once more before it may finish.
			const call = steps[index++] ?? steps.at(-1)!;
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
				usage,
				warnings: []
			};
		}
	});
}

interface Patch {
	name: string;
	body?: string;
	after?: string;
	plot?: string[];
}

const open = (body: string) => stripSecretsForPlayers(body).trim();

describe('LOR-2085: what gives a plot away is not in the open text of an import', () => {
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
		const userId = `i2085-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({
			id: userId,
			name: 'GM',
			email: `${userId}@canonry.invalid`,
			emailVerified: true
		});
		const [u] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Reach',
				slug: `reach-${randomUUID().slice(0, 8)}`,
				kind: 'homebrew'
			})
			.returning();
		return { universeId: u!.id, userId };
	}

	/** Imports a vault of `pages`, of which the model reads `read`. */
	async function importVault(
		at: { universeId: string; userId: string },
		pages: Page[],
		plot: Plot,
		options: {
			read?: Page[];
			asking?: (jobId: string) => Promise<unknown>;
			onStatements?: () => Promise<unknown>;
		} = {}
	) {
		const playbook = await loadBuiltinPlaybook('obsidian');
		const reader = ArchiveSourceReader.open(
			zipSync(Object.fromEntries(pages.map((page) => [page.path, strToU8(page.text)])))
		);
		const documents = await documentsForPlaybook('obsidian', reader);
		const admission = await admitAndCreateImportJob(db, {
			universeId: at.universeId,
			createdBy: at.userId,
			sourceType: 'obsidian',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: '/tmp/export.zip',
			artefactBytes: 1,
			artefactSha256: randomUUID(),
			documentCount: documents.length,
			budgetCredits: 1000,
			estimate: { documentCount: documents.length, estimatedMinutes: 1, estimatedCredits: 1 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		const inOrder = documents.flatMap((doc) =>
			(options.read ?? pages).flatMap((page) =>
				page.path === doc.sourcePath ? [{ ...page, id: doc.id }] : []
			)
		);
		const languageModel = model(
			inOrder,
			plot,
			() => Promise.resolve(options.asking?.(admission.jobId)),
			options.onStatements
		);
		await new ImportJobRunner().run({
			db,
			driver: new GatewayDriver({
				parallel: 1,
				gateway: (inner) => inner,
				models: {
					resolve: async () => ({
						languageModel,
						provider: 'test',
						modelId: 'test-cheap',
						params: { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 }
					})
				}
			}),
			dbJobId: admission.jobId,
			universeId: at.universeId,
			sourceSystem: 'obsidian',
			userId: at.userId,
			playbook,
			documents,
			sources: reader,
			images: new InMemoryImageStore(),
			budget: { maxCredits: 1000 },
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
			similarity: () => 0.1,
			embedRelationLabel: embed,
			timeoutMs: 60_000
		});
		return admission.jobId;
	}

	const cards = async (universeId: string) =>
		(
			await db
				.select({
					id: proposalTable.id,
					kind: proposalTable.kind,
					outcome: proposalTable.outcome,
					patch: proposalTable.patch,
					evidence: proposalTable.evidence,
					jobId: proposalPlan.importJobId
				})
				.from(proposalTable)
				.innerJoin(proposalPlan, eq(proposalPlan.id, proposalTable.planId))
				.where(eq(proposalTable.universeId, universeId))
				.orderBy(proposalTable.createdAt, proposalTable.rank)
		).map((row) => ({ ...row, patch: row.patch as Patch }));

	async function acceptAll(universeId: string, pendingOnly = false) {
		for (const card of await cards(universeId)) {
			if (pendingOnly && card.outcome !== 'pending') continue;
			const evidence = card.evidence as {
				sourceRef: { path: string };
				contentHash: string;
			};
			await acceptImportProposal(db, {
				proposalId: card.id,
				sourceSystem: 'obsidian',
				externalId: evidence.sourceRef.path,
				sourceUrl: null,
				contentHash: evidence.contentHash,
				importJobId: card.jobId!
			});
		}
	}

	const summary =
		'Odile Marrow runs the ferry at the ford. She secretly reports to the toll wardens.';
	const odile: Page = {
		path: 'Odile Marrow.md',
		text: summary,
		entry: { name: 'Odile Marrow', summary }
	};
	/** The same page, changed at the source. */
	const later = `${summary} She keeps a dog.`;
	const changed: Page = {
		...odile,
		text: later,
		entry: { name: 'Odile Marrow', summary: later }
	};
	const secret = 'She secretly reports to the toll wardens.';

	const theEntry = async (universeId: string) =>
		(await db.select().from(entity).where(eq(entity.universeId, universeId)))[0]!;
	const bram = 'Bram Toll keeps the tolls. She secretly reports to the toll wardens.';
	const other: Page = {
		path: 'Bram Toll.md',
		text: bram,
		entry: { name: 'Bram Toll', summary: bram }
	};
	const cardOf = async (universeId: string, name: string) =>
		(await cards(universeId)).find((card) => card.patch.name === name)!;
	const pending = async (universeId: string) =>
		(await cards(universeId)).find((card) => card.outcome === 'pending')!;
	const session: Page = {
		path: 'Session 3.md',
		text: '# Session 3\n\nOdile Marrow secretly pays the wardens.\n'
	};
	const paid = 'Odile Marrow secretly pays the wardens.';
	const changedAgain: Page = {
		...odile,
		text: `${later} She sings.`,
		entry: { name: 'Odile Marrow', summary: `${later} She sings.` }
	};

	const marks = async (universeId: string) => {
		const { id } = await theEntry(universeId);
		return (await plotMarks(db, universeId, [id])).get(id) ?? [];
	};
	const settle = async (universeId: string, choice: 'keep' | 'show') => {
		const card = await pending(universeId);
		await settlePlot(db, { universeId, proposalId: card.id, choice });
	};

	it('marks the sentence on the card and leaves the text as it was written', async () => {
		const at = await world();
		await importVault(at, [odile], /secretly/);
		const [card] = await cards(at.universeId);

		expect(card!.patch.body).toBe(summary);
		expect(cardPlot(card!.patch)).toEqual([secret]);
	});

	it('marks what a page adds to another entry, where its lines have no full stop', async () => {
		const at = await world();
		const session: Page = {
			path: 'Session 3.md',
			text: '# Session 3\n\n- Odile Marrow lost her pole at the ford\n- Odile Marrow secretly pays the wardens\n'
		};
		await importVault(at, [odile, session], /secretly/);
		const [card] = await cards(at.universeId);

		expect(open(card!.patch.body!)).toContain('pays the wardens');
		expect(cardPlot(card!.patch).join(' ')).toContain('pays the wardens');
		expect(cardPlot(card!.patch)).toContain(secret);
		expect(cardPlot(card!.patch).join(' ')).not.toContain('lost her pole');
	});

	it('keeps the sentence from players only on the GM click', async () => {
		const at = await world();
		await importVault(at, [odile], /secretly/);
		await settle(at.universeId, 'keep');
		const [card] = await cards(at.universeId);

		expect(open(card!.patch.body!)).toBe('Odile Marrow runs the ferry at the ford.');
		expect(card!.patch.body).toContain(secret);
		expect(cardPlot(card!.patch)).toEqual([]);

		// The page read again opens nothing the GM kept back.
		await importVault(at, [changed], /secretly/);
		const [again] = await cards(at.universeId);
		// The secret stays where it stood, so it parts what was one paragraph.
		expect(open(again!.patch.body!).split(/\n+/)).toEqual([
			'Odile Marrow runs the ferry at the ford.',
			'She keeps a dog.'
		]);
		expect(cardPlot(again!.patch)).toEqual([]);
	});

	it('keeps a marked sentence under the secrets on accept, and marks it again once in the open', async () => {
		const at = await world();
		await importVault(at, [odile], /secretly/);
		await acceptAll(at.universeId);
		const { id, slug } = await theEntry(at.universeId);

		expect(await marks(at.universeId)).toEqual([]);
		// The GM takes it out of its secret block.
		await db.update(entity).set({ body: summary }).where(eq(entity.id, id));
		expect(await marks(at.universeId)).toEqual([secret]);

		await db
			.update(entity)
			.set({ body: summary.replace('secretly ', '') })
			.where(eq(entity.id, id));
		expect(await marks(at.universeId)).toEqual([]);

		await db.update(entity).set({ body: summary }).where(eq(entity.id, id));
		await revealEntityLive(db, { universeId: at.universeId, entityId: id, sessionEntityId: null });
		expect(await marks(at.universeId)).toEqual([]);

		// What players read carries the text and nothing of the mark.
		const page = await publicEntityBySlug(db, at.universeId, slug);
		expect(JSON.stringify(page)).not.toContain('plot');
	});

	it('marks no more, on a later card or reveal, what the GM leaves in the open', async () => {
		const at = await world();
		await importVault(at, [odile], /secretly/);
		await settle(at.universeId, 'show');
		await acceptAll(at.universeId);

		expect(await marks(at.universeId)).toEqual([]);

		await importVault(at, [changed], /secretly/);
		const update = (await cards(at.universeId)).find((card) => card.outcome === 'pending')!;
		expect(update.patch.after).toContain(secret);
		expect(cardPlot(update.patch)).toEqual([]);
	});

	it.each(['keep', 'show'] as const)(
		'marks the same words on another entry after the GM chose "%s" on one',
		async (choice) => {
			const at = await world();
			await importVault(at, [odile], /secretly/);
			await settle(at.universeId, choice);
			await importVault(at, [odile, other], /secretly/, { read: [other] });

			const card = await cardOf(at.universeId, 'Bram Toll');
			expect(cardPlot(card.patch)).toEqual([secret]);
		}
	);

	it('keeps back on a waiting update card through every later reading', async () => {
		const at = await world();
		await importVault(at, [odile], null);
		await acceptAll(at.universeId);
		await importVault(at, [changed], /dog/);
		await settle(at.universeId, 'keep');
		for (const page of [changedAgain, changed]) {
			await importVault(at, [page], null);
			const update = await pending(at.universeId);
			expect(open(update.patch.after!)).not.toContain('grey dog');
			expect(open(update.patch.after!)).not.toContain('keeps a dog');
			expect(update.patch).toMatchObject({ plotKept: ['She keeps a dog.'] });
		}
	});

	it('keeps back what another page added when the entry page is read again', async () => {
		const at = await world();
		await importVault(at, [odile], null);
		await acceptAll(at.universeId);
		await importVault(at, [changed], null);
		await importVault(at, [changed, session], /pays/, { read: [session] });
		await settle(at.universeId, 'keep');
		await importVault(at, [changedAgain, session], null, { read: [changedAgain] });

		const update = await pending(at.universeId);
		expect(update.patch.after).toContain(paid);
		expect(open(update.patch.after!)).not.toContain('pays the wardens');
		expect(update.patch).toMatchObject({ plotKept: [paid] });
	});

	const pole = 'Odile Marrow lost her pole.';
	const both: Page = { ...session, text: `# Session 3\n\n${pole} ${paid}\n` };

	it.each([
		['drops', `# Session 3\n\n${paid}\n`],
		['marks private', `# Session 3\n\n${paid}\n\n%% ${pole} %%\n`]
	])('takes off the card the sentence beside a kept one once its page %s it', async (_, text) => {
		const at = await world();
		await importVault(at, [odile], null);
		await acceptAll(at.universeId);
		await importVault(at, [odile, both], /pays/, { read: [both] });
		await settle(at.universeId, 'keep');
		await importVault(at, [odile, { ...session, text }], null, {
			read: [{ ...session, text }]
		});

		const update = await pending(at.universeId);
		expect(open(update.patch.after!)).not.toContain('lost her pole');
		expect(open(update.patch.after!)).not.toContain('pays the wardens');
	});

	it('takes off what a second file no longer says beside a sentence kept of it', async () => {
		const at = await world();
		await importVault(at, [odile, second], /pays/);
		await settle(at.universeId, 'keep');
		const text = 'Odile Marrow secretly pays the wardens.';
		const less: Page = { ...second, text, entry: { name: 'The Odile Marrow', summary: text } };
		await importVault(at, [odile, less], null, { read: [less] });

		const [card] = await cards(at.universeId);
		expect(card!.patch.body).not.toContain('is old');
		expect(open(card!.patch.body!)).not.toContain('pays the wardens');
	});

	const before = 'Odile Marrow runs the ferry at the ford.';
	const spy = 'She secretly pays the wardens.';
	const owns = 'She owns a boat.';
	const fenced = (text: string) => `:::secret\n${text}\n:::`;

	it.each([
		[
			'an update card whose own text says an addition mid-paragraph',
			{ before, after: `${before} ${spy} She keeps a dog.` },
			{ additions: [{ text: spy }] }
		],
		[
			'a new card whose own words say a note again',
			{ body: `${before} ${spy} She keeps a dog.` },
			{ ownText: `${before} ${spy} She keeps a dog.`, notes: { b: spy } }
		],
		[
			'an item of a list',
			{ body: `${before}\n\n- A pole.\n- ${spy}\n- A rope.` },
			{ ownText: `${before}\n\n- A pole.\n- ${spy}\n- A rope.` }
		],
		['a sentence said twice', { body: `${before} ${spy}\n\n${spy}` }, { notes: { b: spy } }],
		[
			'a sentence beside a secret block, said inside it too',
			{ body: `${before} ${spy}\n\n${fenced(`It is old.\n\n${spy}\n\nIt leaks.`)}` },
			{ additions: [{ text: spy }] }
		],
		[
			'text with CRLF line ends',
			{ body: `${before}\r\n\r\n${spy}\r\nShe keeps a dog.` },
			{ ownText: `${before}\r\n\r\n${spy}\r\nShe keeps a dog.`, notes: { b: spy } }
		]
	])('keeps from players %s, with every fence whole', async (_, patch, evidence) => {
		const at = await world();
		await importVault(at, [odile], null);
		const card = await pending(at.universeId);
		await db
			.update(proposalTable)
			.set({ patch: { name: 'Odile Marrow', ...patch, plot: [spy] }, evidence })
			.where(eq(proposalTable.id, card.id));
		await settle(at.universeId, 'keep');

		const kept = (await pending(at.universeId)).patch;
		const players = stripSecretsForPlayers((kept.after ?? kept.body)!);
		expect(players).toContain(before);
		expect(players).not.toContain('pays the wardens');
		expect(players).not.toContain(':::');
	});

	it('writes nothing where a keep would leave the sentence readable', async () => {
		const at = await world();
		await importVault(at, [odile], null);
		const card = await pending(at.universeId);
		const patch = { name: 'Odile Marrow', body: `## ${owns}\n\n${owns}`, plot: [owns] };
		await db.update(proposalTable).set({ patch }).where(eq(proposalTable.id, card.id));

		await expect(settle(at.universeId, 'keep')).rejects.toThrow(PlotNotKeptError);
		expect((await pending(at.universeId)).patch).toEqual(patch);
	});

	it('changes the card version when a reading changes its marks alone', async () => {
		const at = await world();
		await importVault(at, [odile], null);
		const version = async () =>
			((await pending(at.universeId)).evidence as { version?: number }).version ?? 0;
		const before = await version();
		const same: Page = { ...odile, text: `${summary}\n` };
		await importVault(at, [same], /secretly/);

		expect(cardPlot((await pending(at.universeId)).patch)).toEqual([secret]);
		expect(await version()).toBeGreaterThan(before);
	});

	it('keeps a "leave in the open" on an update card through a later reading', async () => {
		const at = await world();
		await importVault(at, [odile], null);
		await acceptAll(at.universeId);
		await importVault(at, [changed], /dog/);
		await settle(at.universeId, 'show');
		await importVault(at, [changedAgain], null);

		expect((await pending(at.universeId)).patch).toMatchObject({
			plotDismissed: ['She keeps a dog.']
		});
	});

	const again = 'Odile Marrow is old. Odile Marrow secretly pays the wardens.';
	const second: Page = {
		path: 'The Odile Marrow.md',
		text: again,
		entry: { name: 'The Odile Marrow', summary: again }
	};

	it('marks what a second file of one entry adds to its card', async () => {
		const at = await world();
		await importVault(at, [odile, second], /secretly/);
		const [card, ...others] = await cards(at.universeId);

		expect(others).toEqual([]);
		expect(open(card!.patch.body!)).toContain('pays the wardens');
		expect(cardPlot(card!.patch)).toContain(paid);
		expect(cardPlot(card!.patch)).toContain(secret);
	});

	it('keeps back on a second file what the GM kept back of the first', async () => {
		const at = await world();
		await importVault(at, [odile], /secretly/);
		await settle(at.universeId, 'keep');
		const text = `${summary} She sings.`;
		const copy: Page = { ...second, text, entry: { name: 'The Odile Marrow', summary: text } };
		await importVault(at, [odile, copy], null, { read: [copy] });

		const card = await cardOf(at.universeId, 'Odile Marrow');
		expect(open(card.patch.body!)).toContain('She sings.');
		expect(open(card.patch.body!)).not.toContain(secret);
	});

	it('carries the marks and the choices of a card said to be the same as another', async () => {
		const at = await world();
		const text = 'The Widow secretly pays the wardens. The Widow secretly owns a boat.';
		const widow: Page = {
			path: 'The Widow.md',
			text,
			entry: { name: 'The Widow', summary: text }
		};
		await importVault(at, [odile, widow], /secretly/);
		const card = await cardOf(at.universeId, 'The Widow');
		const stays = await cardOf(at.universeId, 'Odile Marrow');
		const owns = 'The Widow secretly owns a boat.';
		await db
			.update(proposalTable)
			.set({
				patch: {
					...card.patch,
					plot: [paid.replace('Odile Marrow', 'The Widow')],
					plotKept: [owns]
				},
				evidence: { ...(card.evidence as object), ambiguousCandidateIds: [stays.id] }
			})
			.where(eq(proposalTable.id, card.id));
		await acceptSameAs(db, {
			universeId: at.universeId,
			proposalId: card.id,
			sameAsId: stays.id,
			sourceSystem: 'obsidian',
			externalId: widow.path,
			sourceUrl: null,
			contentHash: 'x',
			importJobId: card.jobId!
		});

		const merged = await cardOf(at.universeId, 'Odile Marrow');
		expect(cardPlot(merged.patch)).toContain('The Widow secretly pays the wardens.');
		expect(open(merged.patch.body!)).not.toContain('owns a boat');
		expect(merged.patch).toMatchObject({ plotKept: [owns] });
	});

	it('refuses a choice on a card that changed since the GM saw it', async () => {
		const at = await world();
		await importVault(at, [odile], /secretly/);
		const card = await pending(at.universeId);

		await expect(
			settlePlot(db, {
				universeId: at.universeId,
				proposalId: card.id,
				choice: 'show',
				seenVersion: 7
			})
		).rejects.toThrow(ProposalChangedError);
		expect(cardPlot((await pending(at.universeId)).patch)).toEqual([secret]);
	});

	it('sends a page to be checked no more once AI is switched off', async () => {
		const at = await world();
		let checks = 0;
		await importVault(at, [odile, session], null, {
			asking: async () => {
				checks += 1;
			},
			onStatements: () =>
				db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, at.universeId))
		});

		expect(checks).toBe(1);
	});

	it('asks nothing at the table about an entry a tap leaves on its old copy', async () => {
		const at = await world();
		await importVault(at, [odile], null);
		await acceptAll(at.universeId);
		const { id } = await theEntry(at.universeId);
		await revealEntityLive(db, { universeId: at.universeId, entityId: id, sessionEntityId: null });
		await importVault(at, [changed], /dog/);
		await acceptAll(at.universeId, true);
		// The accept kept it under the secrets; the GM takes it out.
		const [entry] = await db.select({ body: entity.body }).from(entity).where(eq(entity.id, id));
		await db
			.update(entity)
			.set({ body: entry!.body.replace(/^:::(secret)?\n/gm, '').replace(/^:::$/gm, '') })
			.where(eq(entity.id, id));

		expect(await marks(at.universeId)).toEqual(['She keeps a dog.']);
		expect((await plotMarks(db, at.universeId, [id], { atTable: true })).size).toBe(0);
	});

	it('says on the import which page could not be checked, and leaves its text as written', async () => {
		const at = await world();
		const jobId = await importVault(at, [odile], new Error('the model is down'));
		const [card] = await cards(at.universeId);
		const [job] = await db.select().from(importJob).where(eq(importJob.id, jobId));

		expect(card!.patch.body).toBe(summary);
		expect(JSON.parse(job!.outcomeNote)).toMatchObject({
			uncheckedPages: { path: 'Odile Marrow.md', count: 1 }
		});
	});

	it('stops the run where the GM key is refused, rather than leaving the page unchecked', async () => {
		const at = await world();

		await expect(
			importVault(at, [odile], new OwnKeyError('anthropic', 'rejected'))
		).rejects.toThrow(OwnKeyError);
		expect(await cards(at.universeId)).toEqual([]);
	});

	it('files nothing of another page when AI is switched off while it is being checked', async () => {
		const at = await world();
		const session: Page = {
			path: 'Session 3.md',
			text: '# Session 3\n\nOdile Marrow lost her pole.\n'
		};
		let calls = 0;
		await importVault(at, [odile, session], null, {
			asking: async () => {
				// The first call is for the character's own page, the second for what the session adds.
				if (++calls === 2) {
					await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, at.universeId));
				}
			}
		});
		const [card] = await cards(at.universeId);

		expect(calls).toBe(2);
		expect(card!.patch.body).toBe(summary);
	});
});
