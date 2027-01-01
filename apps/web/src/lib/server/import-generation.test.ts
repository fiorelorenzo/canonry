/**
 * Guardrail 4 for imports: with a world's generation switched off, no model reads anything. A
 * format a parser can read goes on without one and costs nothing; one that needs a model says
 * so and starts nothing. A gateway key is set here and points nowhere, so any model call
 * would fail the run rather than pass unnoticed.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { eq, getBalance, type Db } from '@canonry/db';
import {
	authoredOrigin,
	importJob,
	mediaAsset,
	modelCall,
	PARSED_IMPORT_MODEL_ID,
	proposalPlan,
	universe,
	user
} from '@canonry/db/schema';
import { afterAll, assert, beforeAll, describe, expect, it, vi } from 'vitest';
import { previewAgain, previewUpload, startImport } from './import-flow.ts';
import { importJobUploadReport } from '@canonry/import';
import { parseOutcomeNote } from '@canonry/import/outcome-note';
import { stripSecretsForPlayers } from '@canonry/lang';
import { load } from '../../routes/w/[universe]/import/[job]/+page.server.ts';
import { proposalsForImportJob } from './onboarding.ts';
import type * as RuntimeEnv from './runtime-env.ts';
import { createOwnDatabase } from '../../test-own-database.ts';

vi.mock('#lib/server/runtime-env.ts', async (actual) => {
	const real = await actual<typeof RuntimeEnv>();
	return {
		env: { ...real.env, AI_GATEWAY_API_KEY: 'unused', AI_GATEWAY_BASE_URL: 'http://127.0.0.1:9' }
	};
});

const held = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('#lib/server/db.ts', () => ({ db: () => held.db }));

function form(fields: Record<string, string | File>) {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
}

describe('an import into a world with generation off', () => {
	let db: Db;
	let dropDatabase: () => Promise<void>;
	let userId: string;
	let universeId: string;
	const importer = () => ({ userId, locale: 'en' as const, generation: false });

	beforeAll(async () => {
		({ db, drop: dropDatabase } = await createOwnDatabase('importgeneration'));
		held.db = db;
		userId = `off-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({ id: userId, name: 'Off', email: `${userId}@example.test` });
		const [row] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Quiet',
				slug: `quiet-${userId}`,
				kind: 'homebrew',
				aiEnabled: false
			})
			.returning();
		universeId = row!.id;
	}, 120_000);

	afterAll(async () => {
		await dropDatabase();
	});

	async function upload() {
		const step = await previewUpload(
			form({ file: new File(['# Mill Row\n\nA street of mills.\n'], 'mill-row.md') }),
			importer()
		);
		if (!step.ok) throw new Error(step.error);
		return step.preview;
	}

	const fields = (tempId: string, playbookId: string) =>
		form({ tempId, playbookId, fileName: 'mill-row.md', fileBytes: '1' });

	it('refuses a format that needs a model, and says generation is off', async () => {
		const uploaded = await previewUpload(
			form({ file: new File(['%PDF-1.4\n%%EOF\n'], 'handout.pdf') }),
			importer()
		);
		if (!uploaded.ok) throw new Error(uploaded.error);
		const { tempId } = uploaded.preview;

		const again = await previewAgain(fields(tempId, 'pdf'), importer());
		expect(again.ok && again.preview).toMatchObject({
			generationOff: true,
			blocked: 'generation_off'
		});

		const started = await startImport(fields(tempId, 'pdf'), {
			...importer(),
			target: async () => ({ universeId })
		});
		expect(started).toMatchObject({ ok: false, status: 400 });
		expect(await db.select().from(importJob).where(eq(importJob.universeId, universeId))).toEqual(
			[]
		);
	});

	it('reads what a parser can read, with no model call and no credits', async () => {
		const preview = await upload();
		expect(preview).toMatchObject({
			generationOff: true,
			blocked: null,
			estimatedCredits: 0
		});
		const before = await getBalance(db, userId);

		const started = await startImport(fields(preview.tempId, preview.playbookId), {
			...importer(),
			target: async () => ({ universeId })
		});
		if (!started.ok) throw new Error(started.error);

		await vi.waitFor(
			async () => {
				const [job] = await db.select().from(importJob).where(eq(importJob.id, started.jobId));
				expect(job).toMatchObject({ status: 'finished', proposalsEmitted: 1, spentCredits: 0 });
			},
			{ timeout: 20_000, interval: 100 }
		);
		expect((await getBalance(db, userId)).totalCredits).toBe(before.totalCredits);
		const calls = await db.select().from(modelCall).where(eq(modelCall.universeId, universeId));
		expect(calls.every((call) => call.provider === 'deterministic-fake')).toBe(true);
	}, 30_000);

	async function readWithParser(
		fileName: string,
		content: string | Uint8Array<ArrayBuffer>,
		playbookId?: string
	) {
		const uploaded = await previewUpload(form({ file: new File([content], fileName) }), importer());
		if (!uploaded.ok) throw new Error(uploaded.error);
		const started = await startImport(
			form({
				tempId: uploaded.preview.tempId,
				playbookId: playbookId ?? uploaded.preview.playbookId,
				fileName,
				fileBytes: String(content.length)
			}),
			{ ...importer(), target: async () => ({ universeId }) }
		);
		if (!started.ok) throw new Error(started.error);
		await vi.waitFor(
			async () => {
				const [job] = await db.select().from(importJob).where(eq(importJob.id, started.jobId));
				expect(job).toMatchObject({ status: 'finished' });
			},
			{ timeout: 20_000, interval: 100 }
		);
		return proposalsForImportJob(db, started.jobId);
	}

	it('proposes the whole note, links as written, and no relation the export does not list', async () => {
		const proposals = await readWithParser(
			'tam.md',
			'---\ntags: [npc]\n---\n# Tam\n\nKeeps the toll at [[Cairnmouth|the port]].\n\n## Debts\n\n- owes [[The Ashen Ledger]]\n'
		);

		expect(proposals).toMatchObject([
			{
				kind: 'create',
				modelId: PARSED_IMPORT_MODEL_ID,
				patch: {
					name: 'Tam',
					body: 'Keeps the toll at the port.\n:::gmnote\n- the port: [[Cairnmouth]]\n:::\n\n## Debts\n\n- owes [[The Ashen Ledger]]'
				}
			}
		]);
		// The GM's own text while it waits, so it is not drawn as the Loremaster's (RD3).
		const [waiting] = proposals;
		expect(authoredOrigin(waiting!.origin, waiting!.modelId)).toBe('gm');
		// And no Loremaster stands over a run a parser does.
		const [job] = await db.select().from(importJob).where(eq(importJob.universeId, universeId));
		const page = await load({
			params: { job: job!.id },
			cookies: { set: () => {} },
			url: new URL('http://localhost'),
			locals: { user: { id: userId }, locale: 'en' }
		} as unknown as Parameters<typeof load>[0]);
		expect(page).toMatchObject({ byParser: true });
	}, 30_000);

	it('keeps the paragraphs of a Kanka entry', async () => {
		const proposals = await readWithParser(
			'characters/bess-quill.json',
			JSON.stringify({
				id: 1,
				name: 'Bess Quill',
				entity: {
					id: 1,
					type_id: 1,
					name: 'Bess Quill',
					entry: '<p>Bess Quill copies ledgers.</p>\n<p>She never signs them.</p>'
				}
			}),
			'kanka'
		);

		expect(proposals).toMatchObject([
			{ patch: { body: 'Bess Quill copies ledgers.\n\nShe never signs them.' } }
		]);
	}, 30_000);

	const jobOf = async (planId: string) => {
		const [row] = await db
			.select({ outcomeNote: importJob.outcomeNote })
			.from(importJob)
			.innerJoin(proposalPlan, eq(proposalPlan.importJobId, importJob.id))
			.where(eq(proposalPlan.id, planId));
		return parseOutcomeNote(row!.outcomeNote);
	};

	it('names an entry by the heading that opens the note, and otherwise by the file', async () => {
		const note = 'Known as the warden.\n\n## Description\n\nTall, and quiet.';
		const proposals = await readWithParser('Harrow Blackfen.md', `${note}\n`);

		expect(proposals).toMatchObject([{ patch: { name: 'Harrow Blackfen', body: note } }]);

		// A template's section heading is not the entry's name: the note has another like it.
		const sections = '# Description\n\nSalt flats.\n\n# History\n\nOnce a sea.';
		const templated = await readWithParser('Khar Flats.md', `${sections}\n`);
		expect(templated).toMatchObject([{ patch: { name: 'Khar Flats', body: sections } }]);
	}, 30_000);

	it('hides Obsidian comments and never shows a link’s real name where the note showed another', async () => {
		const proposals = await readWithParser(
			'Gate.md',
			'# Gate\n\nThe [[Lord Vex|masked stranger]] waits. %% he is Vex %%\n\n![[portrait.png]]\n\n%%\nplot: Vex dies\n%%\n'
		);
		const { patch, planId } = proposals[0]!;
		assert(typeof patch === 'object' && patch !== null && 'body' in patch);
		const { body } = patch;
		assert(typeof body === 'string');

		const players = stripSecretsForPlayers(body);
		expect(players).toContain('The masked stranger waits.');
		expect(players).not.toMatch(/Vex|portrait|%%/);
		expect(body).toContain('[[Lord Vex]]');
		expect(body).toContain('he is Vex');
		expect(body).toContain('plot: Vex dies');
		expect(body).not.toContain('portrait');
		// The picture is the job's to keep or name, and this upload has no file for it.
		const [planned] = await db.select().from(proposalPlan).where(eq(proposalPlan.id, planId!));
		const [done] = await db.select().from(importJob).where(eq(importJob.id, planned!.importJobId!));
		expect(importJobUploadReport(done!.checkpoint).dropped).toEqual([
			{ path: 'portrait.png', why: 'missing' }
		]);
		expect(await jobOf(planId!)).toMatchObject({
			kind: 'finished'
		});
	}, 30_000);

	it('stores the pictures a note shows, and puts them on its card (LOR-2259)', async () => {
		const mediaRoot = await mkdtemp(path.join(tmpdir(), 'canonry-import-media-'));
		vi.stubEnv('MEDIA_ROOT', mediaRoot);
		// A PNG as far as the store reads one: its signature and a 2x2 header.
		const png = new Uint8Array([
			0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0,
			2, 0, 0, 0, 2
		]);
		const proposals = await readWithParser(
			'notes.zip',
			zipSync({ 'Mab.md': strToU8('# Mab\n\n![[mab.png]]\n\nSells eels.\n'), 'mab.png': png }),
			'generic'
		);

		const stored = await db.select().from(mediaAsset).where(eq(mediaAsset.universeId, universeId));
		expect(stored).toMatchObject([{ entityId: null, mimeType: 'image/png' }]);
		expect(proposals).toMatchObject([
			{ patch: { name: 'Mab', pictures: [{ assetId: stored[0]!.id, path: 'mab.png' }] } }
		]);
		vi.unstubAllEnvs();
		await rm(mediaRoot, { recursive: true, force: true });
	}, 30_000);

	it('refuses a note the editor could not save, and says which', async () => {
		const long = `# Tome\n\n${'Long. '.repeat(100_000)}\n`;
		const uploaded = await previewUpload(form({ file: new File([long], 'tome.md') }), importer());
		if (!uploaded.ok) throw new Error(uploaded.error);
		const started = await startImport(
			fields(uploaded.preview.tempId, uploaded.preview.playbookId),
			{
				...importer(),
				target: async () => ({ universeId })
			}
		);
		if (!started.ok) throw new Error(started.error);

		await vi.waitFor(
			async () => {
				const [job] = await db.select().from(importJob).where(eq(importJob.id, started.jobId));
				expect(job).toMatchObject({ status: 'finished', proposalsEmitted: 0 });
				expect(parseOutcomeNote(job!.outcomeNote)).toMatchObject({
					tooLong: { path: 'tome.md', count: 1 }
				});
			},
			{ timeout: 20_000, interval: 100 }
		);
	}, 30_000);
});
