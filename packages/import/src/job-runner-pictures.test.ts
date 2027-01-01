/**
 * LOR-2259: the pictures of an upload reach the entries that show them, by code and through an
 * accept, and every one that does not is named with why. The model here only names entries.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cardVersion, closeDb, eq, getImportJob, undoAcceptedProposal, type Db } from '@canonry/db';
import { entity, mediaAsset, proposal, universe, user } from '@canonry/db/schema';
import type { Embedder } from '@canonry/copilot';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';
import { ArchiveSourceReader } from './archive.js';
import { documentsForPlaybook } from './documents.js';
import type { ImportDriver, ImportJob, JobEvent } from './driver.js';
import {
	acceptImportProposal,
	admitAndCreateImportJob,
	importJobUploadReport,
	ImportJobRunner
} from './job-runner.js';
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';
import { jobPictures, picturesOfPage } from './job-pictures.js';
import { MediaAssetImageStore } from './media-store.js';
import { loadBuiltinPlaybook } from './playbook.js';

const stubEmbed: Embedder = async (texts) => texts.map(() => [0, 0, 0]);

/** A PNG as far as the store reads one: its signature and a 2x2 header, told apart by `mark`. */
const png = (mark: number) =>
	new Uint8Array([
		0x89,
		0x50,
		0x4e,
		0x47,
		0x0d,
		0x0a,
		0x1a,
		0x0a,
		0,
		0,
		0,
		13,
		0x49,
		0x48,
		0x44,
		0x52,
		0,
		0,
		0,
		2,
		0,
		0,
		0,
		2,
		mark
	]);

/** The entries a reading of each page finds, the page's own first. */
const ENTRIES: Record<string, [name: string, summary: string][]> = {
	'Characters/Aldric Vane.md': [
		['Corvin Ashe', 'Corvin Ashe pays the captain.'],
		['Aldric Vane', 'Aldric Vane was dismissed from the watch.']
	],
	'Places/The Gilded Rat.md': [['The Gilded Rat', 'An inn in the Lantern Quarter.']]
};

const FILES = {
	'Characters/Aldric Vane.md': strToU8(
		'# Aldric Vane\n\n![[images/aldric-vane.png]]\n\nAldric Vane was dismissed from the watch. Corvin Ashe pays the captain.\n\n![[images/not-here.png]]\n\n%% ![[images/scar.png]] %%\n'
	),
	'Places/The Gilded Rat.md': strToU8(
		'# The Gilded Rat\n\n![the inn](../images/the%20gilded%20rat.png)\n<img src="../images/sign.gif">\n\nAn inn in the Lantern Quarter.\n'
	),
	'images/aldric-vane.png': png(1),
	'images/the gilded rat.png': png(2),
	'images/scar.png': png(3),
	'images/unused.png': png(4),
	'images/sign.gif': strToU8('GIF89a'),
	'empty.md': new Uint8Array()
};

const driver: ImportDriver = {
	startJob(job: ImportJob) {
		async function* events(): AsyncGenerator<JobEvent> {
			for (const document of job.documents) {
				const found = ENTRIES[document.sourcePath] ?? [];
				for (const [at, [name, summary]] of found.entries()) {
					yield {
						type: 'proposal',
						jobId: job.id,
						documentId: document.id,
						step: 1,
						proposal: {
							kind: 'entity',
							payload: {
								localId: `e${at}`,
								type: document.sourcePath.startsWith('Places') ? 'place' : 'character',
								name,
								aliases: [],
								summary,
								sourceRef: { documentId: document.id, path: document.sourcePath },
								evidenceSpan: { start: 0, end: 10 },
								language: 'en'
							}
						}
					};
				}
				yield {
					type: 'progress',
					jobId: job.id,
					documentId: document.id,
					step: 2,
					status: 'finished',
					entityCount: found.length,
					relationCount: 0,
					detail: ''
				};
			}
		}
		return Object.assign(events(), { jobId: job.id });
	},
	cancel() {}
};

describe('the pictures of an upload', () => {
	let db: Db;
	let mediaRoot: string;

	beforeAll(async () => {
		db = openTestDb();
		mediaRoot = await mkdtemp(path.join(tmpdir(), 'canonry-pictures-'));
	});

	afterAll(async () => {
		await closeDb(db);
		await rm(mediaRoot, { recursive: true, force: true });
	});

	async function newWorld() {
		const userId = `pictures-${randomUUID().slice(0, 8)}`;
		await db
			.insert(user)
			.values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid`, emailVerified: true });
		const [world] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Valdoria',
				slug: `valdoria-${userId}`,
				kind: 'homebrew'
			})
			.returning();
		return { universeId: world!.id, userId };
	}

	async function imported(
		files: Record<string, Uint8Array> = FILES,
		into?: Awaited<ReturnType<typeof newWorld>>
	) {
		const { universeId, userId } = into ?? (await newWorld());
		const playbook = await loadBuiltinPlaybook('generic');
		const bytes = zipSync(files);
		const sources = ArchiveSourceReader.openUpload(bytes, 'notes.zip');
		const documents = await documentsForPlaybook('generic', sources);
		const admission = await admitAndCreateImportJob(db, {
			universeId,
			createdBy: userId,
			sourceType: 'generic',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: '/tmp/pictures.zip',
			artefactBytes: bytes.byteLength,
			artefactSha256: createHash('sha256').update(bytes).digest('hex'),
			documentCount: documents.length,
			budgetCredits: 1000,
			estimate: { documentCount: documents.length, estimatedMinutes: 1, estimatedCredits: 0 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		await new ImportJobRunner().run({
			db,
			driver,
			dbJobId: admission.jobId!,
			universeId,
			sourceSystem: 'generic',
			userId: null,
			playbook,
			documents,
			sources,
			images: new MediaAssetImageStore({ db, universeId, mediaRoot }),
			budget: { maxCredits: 1000 },
			similarity: () => 0.1,
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
			embedRelationLabel: stubEmbed,
			timeoutMs: 60_000
		});
		const cards = await db.select().from(proposal).where(eq(proposal.universeId, universeId));
		const card = (name: string) =>
			cards.find((one) => (one.patch as { name: string }).name === name)!;
		const report = importJobUploadReport((await getImportJob(db, admission.jobId!)).checkpoint);
		const assets = () => db.select().from(mediaAsset).where(eq(mediaAsset.universeId, universeId));
		const accept = (name: string, choice: { leftPictures?: string[] } = {}) =>
			acceptImportProposal(db, {
				...choice,
				proposalId: card(name).id,
				decidedBy: userId,
				sourceSystem: 'generic',
				externalId: name,
				sourceUrl: null,
				contentHash: 'x',
				importJobId: admission.jobId!
			});
		return { universeId, userId, card, report, assets, accept };
	}

	it('names every picture it keeps and every one it does not, with why', async () => {
		const { report } = await imported();

		expect(report.kept).toEqual([
			{ path: 'images/aldric-vane.png', entry: 'Aldric Vane' },
			{ path: 'images/scar.png', entry: 'Aldric Vane' },
			{ path: 'images/the gilded rat.png', entry: 'The Gilded Rat' }
		]);
		expect(report.dropped).toEqual([
			{ path: 'images/not-here.png', why: 'missing' },
			{ path: 'images/sign.gif', why: 'format' },
			{ path: 'images/unused.png', why: 'unshown' }
		]);
		expect(report.skipped).toEqual([{ path: 'empty.md', why: 'empty' }]);
	});

	it('keeps a waiting card’s pictures when its changed page is read again', async () => {
		const first = await imported();
		const before = (first.card('Aldric Vane').patch as { pictures: unknown }).pictures;
		const stored = (await first.assets()).length;

		const again = await imported(
			{
				...FILES,
				'Characters/Aldric Vane.md': strToU8(
					`${new TextDecoder().decode(FILES['Characters/Aldric Vane.md'])}\nHe drinks now.\n`
				)
			},
			first
		);

		expect((again.card('Aldric Vane').patch as { pictures: unknown }).pictures).toEqual(before);
		// Nor is a second copy stored that no card holds.
		expect((await again.assets()).length).toBe(stored);
		expect(again.report.kept).toContainEqual({
			path: 'images/aldric-vane.png',
			entry: 'Aldric Vane'
		});
	});

	it('puts a picture redrawn since on the waiting card, as a card changed since', async () => {
		const first = await imported();
		const held = first.card('The Gilded Rat');
		const again = await imported(
			{
				...FILES,
				'Places/The Gilded Rat.md': strToU8(
					`${new TextDecoder().decode(FILES['Places/The Gilded Rat.md'])}\nNew management.\n`
				),
				'images/the gilded rat.png': png(9)
			},
			first
		);
		const card = again.card('The Gilded Rat');
		const pictures = (card.patch as { pictures: { assetId: string; path: string }[] }).pictures;
		expect(pictures.map((one) => one.path)).toEqual(['images/the gilded rat.png']);
		expect(pictures).not.toEqual((held.patch as { pictures: unknown }).pictures);
		// The GM who was shown the card as it was does not accept the new picture unseen.
		expect(cardVersion(card.evidence)).toBeGreaterThan(cardVersion(held.evidence));
	});

	it('attaches none the GM unticked, and gives the cover to the next', async () => {
		const { universeId, card, assets, accept } = await imported();
		const pictures = (card('Aldric Vane').patch as { pictures: { assetId: string }[] }).pictures;
		const [open, hidden] = [...(await assets())]
			.filter((asset) => pictures.some((one) => one.assetId === asset.id))
			.sort((a, b) => Number(a.gmOnly) - Number(b.gmOnly));

		await accept('Aldric Vane', { leftPictures: [open!.id] });

		const [aldric] = await db.select().from(entity).where(eq(entity.universeId, universeId));
		expect(
			(await assets()).filter((asset) => asset.entityId !== null).map((asset) => asset.id)
		).toEqual([hidden!.id]);
		// A picture kept from players is never the cover.
		expect(aldric!.coverAssetId).toBeNull();
	});

	it('hides a waiting card’s picture once its page is kept for the GM', async () => {
		const first = await imported();
		const again = await imported(
			{
				...FILES,
				'Places/The Gilded Rat.md': strToU8(
					`---\nvisibility: gm_only\n---\n${new TextDecoder().decode(FILES['Places/The Gilded Rat.md'])}`
				)
			},
			first
		);
		const [held] = (again.card('The Gilded Rat').patch as { pictures: { assetId: string }[] })
			.pictures;
		const asset = (await again.assets()).find((one) => one.id === held!.assetId);
		expect(asset!.gmOnly).toBe(true);
	});

	it('attaches a card’s pictures on its accept and lets them go on its undo', async () => {
		const { universeId, card, assets, accept } = await imported();
		// Nothing of the world has a picture before the GM accepts (guardrail 6).
		expect((await assets()).map((asset) => asset.entityId)).toEqual([null, null, null]);

		await accept('Aldric Vane');
		const [aldric] = await db.select().from(entity).where(eq(entity.universeId, universeId));
		const held = (await assets()).filter((asset) => asset.entityId === aldric!.id);
		expect(held).toHaveLength(2);
		// The one only a comment shows is kept from players, and is not the cover.
		const open = held.find((asset) => !asset.gmOnly)!;
		expect(held.filter((asset) => asset.gmOnly)).toHaveLength(1);
		expect(aldric!.coverAssetId).toBe(open.id);

		await undoAcceptedProposal(db, { universeId, proposalId: card('Aldric Vane').id });
		expect((await assets()).map((asset) => asset.entityId)).toEqual([null, null, null]);

		await accept('Aldric Vane');
		expect((await assets()).filter((asset) => asset.entityId !== null)).toHaveLength(2);
	});
});

describe('the pictures of a page kept whole for the GM', () => {
	/** What one page of the upload shows, read as its only page. */
	async function shown(files: Record<string, Uint8Array>, page: string, kanka?: object) {
		const archive = ArchiveSourceReader.open(zipSync(files));
		const sources = kanka ? Object.assign(archive, { kanka: () => kanka }) : archive;
		const pictures = await jobPictures(sources, 'generic', [{ sourcePath: page }]);
		return picturesOfPage(sources, pictures, page);
	}

	it('hides every picture of a note whose frontmatter keeps it from players', async () => {
		const note = '---\nvisibility: gm_only\n---\n# The traitor\n\n![[traitor.png]]\n';
		expect(
			await shown({ 'traitor.md': strToU8(note), 'traitor.png': png(1) }, 'traitor.md')
		).toEqual([{ path: 'traitor.png', hidden: true }]);
	});

	it('hides a private Kanka record’s pictures, its own included', async () => {
		const record = JSON.stringify({ entity: { entry: '<img src="../gallery/map.png">' } });
		const document = {
			isPrivate: true,
			image: 'gallery/face.png',
			text: '<img src="../gallery/map.png">'
		};
		const kanka = { document: () => document };
		expect(
			await shown(
				{
					'characters/vex.json': strToU8(record),
					'gallery/face.png': png(1),
					'gallery/map.png': png(2)
				},
				'characters/vex.json',
				kanka
			)
		).toEqual([
			{ path: 'gallery/face.png', hidden: true },
			{ path: 'gallery/map.png', hidden: true }
		]);
	});
});
