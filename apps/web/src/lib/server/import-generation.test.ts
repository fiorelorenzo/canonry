/**
 * Guardrail 4 for imports: with a world's generation switched off, no model reads anything. A
 * format a parser can read goes on without one and costs nothing; one that needs a model says
 * so and starts nothing. A gateway key is set here and points nowhere, so any model call
 * would fail the run rather than pass unnoticed.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, getBalance, type Db } from '@canonry/db';
import { importJob, modelCall, universe, user } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { previewAgain, previewUpload, startImport } from './import-flow.ts';
import type * as RuntimeEnv from './runtime-env.ts';

vi.mock('#lib/server/runtime-env.ts', async (actual) => {
	const real = await actual<typeof RuntimeEnv>();
	return {
		env: { ...real.env, AI_GATEWAY_API_KEY: 'unused', AI_GATEWAY_BASE_URL: 'http://127.0.0.1:9' }
	};
});

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

function form(fields: Record<string, string | File>) {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
}

describe('an import into a world with generation off', () => {
	let db: Db;
	let userId: string;
	let universeId: string;
	const importer = () => ({ userId, locale: 'en' as const, generation: false });

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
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
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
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
});
