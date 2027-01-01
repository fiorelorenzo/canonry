/**
 * LOR-2091: an import asks what to do with the pages it recognises as rules before anything reads
 * them, and does it. The real upload, quote, start, queue, runner and job page; only the model is
 * replaced, by one that reads each document and proposes nothing. The queue acts on every import
 * job of its database, so this file has its own.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	deleteRulesPage,
	eq,
	getBalance,
	getImportJob,
	listRulesPages,
	recordEntitySourceRef,
	updateRulesPage,
	type Db
} from '@canonry/db';
import {
	creditTransaction,
	entity,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user,
	userBilling
} from '@canonry/db/schema';
import {
	countImportDocuments,
	ImportJobRunner,
	InMemorySourceReader,
	type ImportDriver,
	type JobEvent,
	type RulesChoice,
	type RunImportJobParams
} from '@canonry/import';
import { zipSync } from 'fflate';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { actions, load } from '../../routes/w/[universe]/import/[job]/+page.server.ts';
import { previewAgain, previewUpload, startImport, type ImportPreview } from './import-flow.ts';
import { runningImports } from './onboarding.ts';
import { createOwnDatabase } from '../../test-own-database.ts';

const held = vi.hoisted(() => ({ db: undefined as unknown, root: '' }));

vi.setConfig({ testTimeout: 180_000, hookTimeout: 120_000 });

vi.mock('#lib/server/db.ts', () => ({ db: () => held.db }));
const checks = vi.hoisted(() => vi.fn());
// An entry saved from the page is indexed by a worker these tests do not run.
vi.mock('#lib/server/jobs/index.ts', async (original) => ({
	...(await original()),
	scheduleCanonSaveJob: checks,
	scheduleEntityIndexJob: () => {}
}));
vi.mock('#lib/server/runtime-env.ts', () => ({
	env: {
		get IMPORT_ROOT() {
			return held.root;
		}
	}
}));

let db: Db;
let dropDatabase: () => Promise<void>;
/** The files the model was given, by path, over one test. */
let read: string[] = [];
/** The paths the job says no model may be shown. */
let withheld: string[] = [];
/** A file the run cannot read, as after a crash. */
let failing: string | null = null;

const model: ImportDriver = {
	cancel: () => {},
	startJob(job) {
		withheld = [...(job.withheld ?? [])];
		async function* events(): AsyncGenerator<JobEvent> {
			for (const document of job.documents) {
				read.push(document.sourcePath);
				const event = { jobId: job.id, documentId: document.id, step: 1 };
				yield {
					...event,
					type: 'usage',
					purpose: 'cheap',
					provider: 'test-provider',
					modelId: 'test-model',
					inputTokens: 10,
					outputTokens: 1,
					credits: 0.001,
					costEur: 0.0001,
					ownKey: false,
					latencyMs: 1
				};
				yield {
					...event,
					type: 'progress',
					status: 'finished',
					entityCount: 0,
					relationCount: 0,
					detail: ''
				};
			}
		}
		return Object.assign(events(), { jobId: job.id });
	}
};

beforeAll(async () => {
	held.root = await mkdtemp(path.join(tmpdir(), 'import-rules-'));
	({ db, drop: dropDatabase } = await createOwnDatabase('importrules'));
	held.db = db;
	const run = ImportJobRunner.prototype.run;
	vi.spyOn(ImportJobRunner.prototype, 'run').mockImplementation(function (
		this: ImportJobRunner,
		params: RunImportJobParams
	) {
		const readFile = params.sources.read.bind(params.sources);
		params.sources.read = async (file) => {
			if (file === failing) throw new Error('the upload went away');
			return readFile(file);
		};
		// A parser's job stays the parser's.
		return run.call(this, params.reading === 'model' ? { ...params, driver: model } : params);
	});
});

afterAll(async () => {
	vi.restoreAllMocks();
	await dropDatabase();
	await rm(held.root, { recursive: true, force: true });
});

beforeEach(() => {
	read = [];
	withheld = [];
	failing = null;
});

const prices = (rope = '1 gp') =>
	[
		'# Harbour market',
		'',
		'| Ware | Cost |',
		'| --- | --- |',
		`| Rope | ${rope} |`,
		'| Torch | 1 cp |',
		'| Lantern | 5 gp |',
		'| Dagger | 2 gp |',
		'| Shield | 10 gp |',
		'| Longsword | 15 gp |',
		''
	].join('\n');
const LORE =
	'# Mira\n\nMira has run the ferry for twenty years. She wants her son to take the oars.\n';
const VAULT = { 'market.md': prices(), 'mira.md': LORE };

interface Account {
	userId: string;
	universeId: string;
}

async function account(freeImportPages = 0): Promise<Account> {
	const userId = `r-${randomUUID().slice(0, 8)}`;
	await db.insert(user).values({ id: userId, name: userId, email: `${userId}@example.test` });
	await getBalance(db, userId);
	await db
		.update(userBilling)
		.set({ subscriptionCredits: 100, freeImportPages })
		.where(eq(userBilling.userId, userId));
	const slug = `rules-${randomUUID().slice(0, 8)}`;
	const [row] = await db
		.insert(universe)
		.values({ ownerUserId: userId, name: slug, slug, kind: 'homebrew' })
		.returning();
	return { userId, universeId: row!.id };
}

function upload(entries: Record<string, string>): File {
	const zipped = zipSync(
		Object.fromEntries(
			Object.entries(entries).map(([file, text]) => [file, new TextEncoder().encode(text)])
		)
	);
	return new File([new Uint8Array(zipped)], 'vault.zip');
}

const importer = (who: Account, generation = true) => ({
	userId: who.userId,
	locale: 'en' as const,
	generation,
	universeId: who.universeId
});

async function preview(
	who: Account,
	entries: Record<string, string>,
	generation = true
): Promise<ImportPreview> {
	const form = new FormData();
	form.set('file', upload(entries));
	const step = await previewUpload(form, importer(who, generation));
	if (!step.ok) throw new Error(step.error);
	return step.preview;
}

/** The fields the screen's forms carry, with the GM's choices. */
function fields(shown: ImportPreview, choices: Record<string, RulesChoice>): FormData {
	const form = new FormData();
	for (const [key, value] of Object.entries({
		tempId: shown.tempId,
		playbookId: shown.playbookId,
		fileName: shown.fileName,
		fileBytes: String(shown.fileBytes),
		quoted: String(shown.estimatedCredits),
		...Object.fromEntries(shown.rulesPages.map((page) => [`rules:${page.id}`, page.choice])),
		...Object.fromEntries(Object.entries(choices).map(([id, c]) => [`rules:${id}`, c]))
	})) {
		form.set(key, value);
	}
	return form;
}

/** The screen again after a choice. */
async function choose(who: Account, shown: ImportPreview, choice: RulesChoice, generation = true) {
	const step = await previewAgain(
		fields(shown, { [shown.rulesPages[0]!.id]: choice }),
		importer(who, generation)
	);
	if (!step.ok) throw new Error(step.error);
	return step.preview;
}

/** Presses the start button the screen draws, and waits for the job to end. */
async function imported(who: Account, shown: ImportPreview, generation = true) {
	const started = await startImport(fields(shown, {}), {
		...importer(who, generation),
		target: async () => ({ universeId: who.universeId })
	});
	if (!started.ok) throw new Error(started.error);
	const { jobId } = started;
	await vi.waitFor(
		async () => {
			expect(['queued', 'running']).not.toContain((await getImportJob(db, jobId)).status);
			expect(runningImports().jobIds).not.toContain(jobId);
		},
		{ timeout: 150_000, interval: 100 }
	);
	const job = await getImportJob(db, jobId);
	const data = await load({
		params: { job: jobId },
		cookies: { set: () => {} },
		url: new URL('http://localhost'),
		locals: { user: { id: who.userId }, locale: 'en' }
	} as unknown as Parameters<typeof load>[0]);
	return {
		jobId,
		status: job.status,
		note: JSON.parse(job.outcomeNote) as { kind: string },
		rules: (data as Exclude<typeof data, void>).job.rulesPages
	};
}

/** What the account was charged, free pages counting as 0, and the free pages it has left. */
async function spent(who: Account) {
	const rows = await db
		.select()
		.from(creditTransaction)
		.where(eq(creditTransaction.userId, who.userId));
	const [billing] = await db.select().from(userBilling).where(eq(userBilling.userId, who.userId));
	return {
		credits: rows.reduce((sum, row) => sum - (row.credits || 0), 0),
		free: billing!.freeImportPages
	};
}

const pagesOf = async (who: Account) =>
	(await listRulesPages(db, who.universeId)).map(({ title, body, origin }) => ({
		title,
		body,
		origin
	}));

describe('the screen that quotes an import with rules pages', () => {
	it('lists them to be kept, quotes the rest, and keeps them as written without a model', async () => {
		const who = await account();

		const shown = await preview(who, VAULT);

		expect(shown.rulesPages).toMatchObject([
			{ title: 'Harbour market', choice: 'keep', choices: ['keep', 'read', 'leave'], note: null }
		]);
		expect({ pages: shown.pages, credits: shown.estimatedCredits }).toEqual({
			pages: 1,
			credits: 2
		});

		const done = await imported(who, shown);

		expect(read).toEqual(['mira.md']);
		// Nor may the model that reads another note open it (B1002).
		expect(withheld).toEqual(['market.md']);
		expect(await pagesOf(who)).toEqual([
			{
				title: 'Harbour market',
				body: prices().replace('# Harbour market\n\n', ''),
				origin: 'import'
			}
		]);
		// The result names the page it made, which is what its title links to (LOR-2092).
		const [stored] = await listRulesPages(db, who.universeId);
		expect(done.rules).toMatchObject({
			kept: [{ title: 'Harbour market', id: stored!.id }],
			left: []
		});
		expect((await spent(who)).credits).toBe(2);

		// Once the page is deleted its title is no longer a link.
		await deleteRulesPage(db, who.universeId, stored!.id);
		const later = (await load({
			params: { job: done.jobId },
			cookies: { set: () => {} },
			url: new URL('http://localhost'),
			locals: { user: { id: who.userId }, locale: 'en' }
		} as unknown as Parameters<typeof load>[0])) as Exclude<Awaited<ReturnType<typeof load>>, void>;
		expect(later.job.rulesPages.kept).toEqual([{ title: 'Harbour market' }]);
	});

	it('takes no free page for a kept page', async () => {
		const who = await account(5);

		await imported(who, await preview(who, VAULT));

		expect(await spent(who)).toEqual({ credits: 0, free: 4 });
	});

	it('leaves a page out, neither read nor charged, and says so by name', async () => {
		const who = await account();
		const shown = await choose(who, await preview(who, VAULT), 'leave');
		expect(shown.estimatedCredits).toBe(2);

		const done = await imported(who, shown);

		expect(read).toEqual(['mira.md']);
		expect(await pagesOf(who)).toEqual([]);
		expect(done.rules.left).toMatchObject([{ title: 'Harbour market' }]);
		expect((await spent(who)).credits).toBe(2);
	});

	it('reads and charges a page the GM asks to read, and the quote says so first', async () => {
		const who = await account();
		const shown = await choose(who, await preview(who, VAULT), 'read');
		expect({ pages: shown.pages, credits: shown.estimatedCredits }).toEqual({
			pages: 2,
			credits: 4
		});

		await imported(who, shown);

		expect(read.sort()).toEqual(['market.md', 'mira.md']);
		expect(await pagesOf(who)).toEqual([]);
		expect((await spent(who)).credits).toBe(4);
	});

	it('does not offer to keep a page longer than a rules page takes', async () => {
		const who = await account();
		const rows = Array.from({ length: 12_000 }, (_, i) => `| Ware ${i} | ${i} gp |`);

		const shown = await preview(who, {
			'market.md': ['| Ware | Cost |', '| --- | --- |', ...rows].join('\n')
		});

		expect(shown.rulesPages).toMatchObject([
			{ choice: 'read', choices: ['read', 'leave'], note: 'too_long' }
		]);
	});

	it('says an import of rules pages alone needed no model', async () => {
		const who = await account();

		const done = await imported(who, await preview(who, { 'market.md': prices() }));

		expect(done).toMatchObject({ status: 'finished', note: { kind: 'rules_only' } });
		expect((await spent(who)).credits).toBe(0);
	});
});

/** Many prices, and the town's talk beneath them: maybe rules, and not surely. */
const tolls = (oar = '9 gp') =>
	[
		'# Ferry tolls',
		'',
		'| Ware | Cost |',
		'| --- | --- |',
		...['Rope', 'Torch', 'Lantern', 'Dagger', 'Shield', 'Saddle', 'Tent', 'Flask', 'Net'].map(
			(ware, i) => `| ${ware} | ${i + 1} gp |`
		),
		`| Oar | ${oar} |`,
		'',
		'Nobody in Ferrow talks about the winter the river stood still.',
		'The chandler lost two sons on the ice and keeps their boots by the door.',
		''
	].join('\n');
const MIXED = { 'tolls.md': tolls(), 'mira.md': LORE };

describe('a page that only may be rules', () => {
	it('is listed to be read, and left so it is quoted, charged and read as any page', async () => {
		const who = await account();

		const shown = await preview(who, MIXED);

		expect(shown.rulesPages).toMatchObject([
			{ title: 'Ferry tolls', maybe: true, choice: 'read', choices: ['keep', 'read', 'leave'] }
		]);
		expect({ pages: shown.pages, credits: shown.estimatedCredits }).toEqual({
			pages: 2,
			credits: 4
		});

		const done = await imported(who, shown);

		expect(read.sort()).toEqual(['mira.md', 'tolls.md']);
		expect(withheld).toEqual([]);
		expect(await pagesOf(who)).toEqual([]);
		expect(done.rules).toMatchObject({ kept: [], left: [] });
		expect((await spent(who)).credits).toBe(4);
	});

	it('is kept when the GM says so, and then stays preselected to be kept', async () => {
		const who = await account(20);
		await imported(who, await choose(who, await preview(who, MIXED), 'keep'));
		expect(await pagesOf(who)).toHaveLength(1);

		const shown = await preview(who, { ...MIXED, 'tolls.md': tolls('12 gp') });

		expect(shown.rulesPages).toMatchObject([{ choice: 'keep', note: 'rules_page' }]);
		expect(shown.rulesPages[0]!.maybe).toBeUndefined();
	});

	it('is not listed when it is too long to be kept', async () => {
		const who = await account();
		const long = tolls() + 'Nobody rows at night.\n'.repeat(10_000);

		const shown = await preview(who, { 'tolls.md': long });

		expect(shown.rulesPages).toEqual([]);
	});
});

describe('the result of two pages of one title', () => {
	it('tells them apart by their path', async () => {
		const who = await account();
		const shown = await preview(who, { 'north/a.md': prices(), 'south/b.md': prices('3 gp') });

		const done = await imported(who, await choose(who, shown, 'leave'));

		expect(done.rules.left).toMatchObject([{ title: 'Harbour market', path: 'north/a.md' }]);
		expect(done.rules.kept).toMatchObject([{ title: 'Harbour market', path: 'south/b.md' }]);
	});
});

describe('a second import', () => {
	const again = async () => {
		const who = await account(20);
		await imported(who, await preview(who, VAULT));
		read = [];
		return who;
	};

	it('does nothing with an unchanged page', async () => {
		const who = await again();
		const [before] = await listRulesPages(db, who.universeId);

		const shown = await preview(who, VAULT);
		expect(shown.rulesPages).toEqual([]);
		const done = await imported(who, shown);

		expect(await listRulesPages(db, who.universeId)).toEqual([before]);
		expect(done.rules).toMatchObject({ kept: [], updated: [], edited: [] });
	});

	it('says no model was needed when only a rules page changed', async () => {
		const who = await again();

		const done = await imported(who, await preview(who, { ...VAULT, 'market.md': prices('2 gp') }));

		expect(done.note.kind).toBe('rules_only');
	});

	it('does not offer to keep a page whose file now has pages with no text', async () => {
		const who = await again();
		const sources = new InMemorySourceReader({ files: VAULT });

		const counted = await countImportDocuments(db, {
			universeId: who.universeId,
			sourceSystem: 'obsidian',
			playbook: 'obsidian',
			sources,
			reading: 'model',
			documents: [{ id: 'doc-1', sourcePath: 'market.md' }],
			known: { 'doc-1': { hash: 'new', pages: 2, scan: { textChars: 100, scanned: 3 } } }
		});

		expect(counted.recognised).toMatchObject([
			{ choice: 'read', choices: ['read', 'leave'], note: 'scanned' }
		]);
	});

	it('brings a changed page up to date while the GM has not edited it', async () => {
		const who = await again();

		const shown = await preview(who, { ...VAULT, 'market.md': prices('2 gp') });
		expect(shown.rulesPages).toMatchObject([{ choice: 'keep', note: 'rules_page' }]);
		const done = await imported(who, shown);

		expect((await pagesOf(who))[0]!.body).toContain('| Rope | 2 gp |');
		expect(await pagesOf(who)).toHaveLength(1);
		expect(done.rules.updated).toMatchObject([{ title: 'Harbour market' }]);
	});

	it('never overwrites a page the GM edited, and says so before and after', async () => {
		const who = await again();
		const [page] = await listRulesPages(db, who.universeId);
		await updateRulesPage(db, who.universeId, page!.id, { title: page!.title, body: 'Mine.' });

		const shown = await preview(who, { ...VAULT, 'market.md': prices('2 gp') });
		expect(shown.rulesPages).toMatchObject([{ choice: 'keep', note: 'edited' }]);
		const done = await imported(who, shown);

		expect((await pagesOf(who))[0]!.body).toBe('Mine.');
		expect(done.rules).toMatchObject({ edited: [{ title: 'Harbour market' }], updated: [] });
	});

	it('does not turn a page read as entries into a rules page by itself', async () => {
		const who = await account(20);
		// An earlier import made an entry of the file, which has since changed.
		const [made] = await db
			.insert(entity)
			.values({
				universeId: who.universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.item,
				name: 'Harbour market',
				slug: 'harbour-market'
			})
			.returning();
		await recordEntitySourceRef(db, {
			entityId: made!.id,
			sourceSystem: 'obsidian',
			externalId: 'market.md',
			sourceUrl: null,
			contentHash: 'as it was',
			lastImportJobId: null
		});

		const shown = await preview(who, VAULT);
		expect(shown.rulesPages).toMatchObject([{ choice: 'read', note: 'read_before' }]);
		await imported(who, shown);

		expect(read.sort()).toEqual(['market.md', 'mira.md']);
		expect(await pagesOf(who)).toEqual([]);
	});
});

describe('with generation off', () => {
	it('keeps the rules pages beside what a parser reads', async () => {
		const who = await account();

		const shown = await preview(who, VAULT, false);
		expect(shown).toMatchObject({ blocked: null, unreadCount: 0, estimatedCredits: 0 });
		const done = await imported(who, shown, false);

		expect(done.rules.kept).toMatchObject([{ title: 'Harbour market' }]);
		expect(await pagesOf(who)).toHaveLength(1);
		expect((await spent(who)).credits).toBe(0);
	});

	// An HTML page tree is a OneNote export, which only a model reads.
	const NOTEBOOK = {
		'Notes/market.htm': `<html><head><title>Harbour market</title></head><body><table>${[
			['Ware', 'Cost'],
			['Rope', '1 gp'],
			['Torch', '1 cp'],
			['Lantern', '5 gp'],
			['Dagger', '2 gp'],
			['Shield', '10 gp']
		]
			.map((row) => `<tr>${row.map((cell) => `<td><p>${cell}</p></td>`).join('')}</tr>`)
			.join('')}</table></body></html>`,
		'Notes/mira.htm':
			'<html><head><title>Mira</title></head><body><p>Mira has run the ferry for years.</p></body></html>'
	};

	/** The notebook as the screen shows it once the GM says it is a OneNote export. */
	async function notebook(who: Account): Promise<ImportPreview> {
		const first = await preview(who, NOTEBOOK, false);
		const form = fields({ ...first, playbookId: 'onenote' }, {});
		const step = await previewAgain(form, importer(who, false));
		if (!step.ok) throw new Error(step.error);
		return step.preview;
	}

	it('keeps the rules pages of a format only a model reads, and leaves the rest unread', async () => {
		const who = await account();

		const shown = await notebook(who);
		expect(shown).toMatchObject({ blocked: null, unreadCount: 1, estimatedCredits: 0 });
		expect(shown.rulesPages).toMatchObject([{ choice: 'keep', choices: ['keep', 'leave'] }]);
		const done = await imported(who, shown, false);

		expect(read).toEqual([]);
		expect(await pagesOf(who)).toEqual([
			{
				title: 'Harbour market',
				body: '| Ware | Cost |\n| --- | --- |\n| Rope | 1 gp |\n| Torch | 1 cp |\n| Lantern | 5 gp |\n| Dagger | 2 gp |\n| Shield | 10 gp |',
				origin: 'import'
			}
		]);
		expect(done.rules).toMatchObject({ kept: [{ title: 'Harbour market' }], unread: 1 });
		expect(done.note).toMatchObject({ kind: 'not_read', documents: 1 });
		expect((await spent(who)).credits).toBe(0);
	});

	it('leaves a page that only may be rules as unread as the others', async () => {
		const who = await account();
		const first = await preview(
			who,
			{
				...NOTEBOOK,
				'Notes/tolls.htm': `<html><head><title>Ferry tolls</title></head><body>${tolls()
					.split('\n')
					.map((line) => `<p>${line}</p>`)
					.join('')}</body></html>`
			},
			false
		);
		const step = await previewAgain(
			fields({ ...first, playbookId: 'onenote' }, {}),
			importer(who, false)
		);
		if (!step.ok) throw new Error(step.error);
		const shown = step.preview;

		const maybe = shown.rulesPages.find((page) => page.maybe)!;
		expect(maybe).toMatchObject({ choice: 'read', choices: ['keep', 'read', 'leave'] });
		expect(shown).toMatchObject({ readable: false, unreadCount: 2 });

		const done = await imported(who, shown, false);

		expect(read).toEqual([]);
		expect(await pagesOf(who)).toHaveLength(1);
		expect(done.rules).toMatchObject({ left: [], unread: 2 });
	});

	it('cannot start when every rules page is left out', async () => {
		const who = await account();

		const shown = await choose(who, await notebook(who), 'leave', false);

		expect(shown.blocked).toBe('generation_off');
	});
});

describe('a run that dies between two rules pages', () => {
	it('lists the page it had kept', async () => {
		const who = await account();
		const shown = await preview(who, { 'a.md': prices(), 'b.md': prices('3 gp') });
		failing = 'b.md';

		const done = await imported(who, shown);

		expect(done.status).toBe('failed');
		expect(await pagesOf(who)).toHaveLength(1);
		expect(done.rules.kept).toMatchObject([{ title: 'Harbour market' }]);
	});
});

describe('a part of an import (LOR-2079)', () => {
	it('counts no kept page among what is read now or what waits', async () => {
		const who = await account(1);
		await db
			.update(userBilling)
			.set({ subscriptionCredits: 0 })
			.where(eq(userBilling.userId, who.userId));

		const shown = await preview(who, {
			...VAULT,
			'zeb.md': '# Zeb\n\nZeb has a boat.\n'
		});

		expect(shown.pages).toBe(2);
		expect(shown.short).toMatchObject({
			part: { pages: 1, credits: 0 },
			waiting: { documents: 1, pages: 1 }
		});
	});
});

describe('a page an import left out', () => {
	const FOG =
		'# Fog\n\nIn thick fog nobody sees past five paces.\n\n%%The keeper lies about it.%%\n';

	async function left(who: Account) {
		const done = await imported(who, await preview(who, { 'fog.md': FOG }));
		const event = {
			params: { job: done.jobId, universe: (await world(who)).slug },
			cookies: { set: () => {} },
			url: new URL('http://localhost'),
			locals: { user: { id: who.userId }, locale: 'en' }
		};
		const page = async () => {
			const data = await load(event as unknown as Parameters<typeof load>[0]);
			return (data as Exclude<typeof data, void>).job.left[0]!;
		};
		const press = (name: 'saveLeft' | 'unsaveLeft', fields: Record<string, string>) => {
			const body = new FormData();
			for (const [key, value] of Object.entries(fields)) body.set(key, value);
			return actions[name]({
				...event,
				request: new Request('http://localhost', { method: 'POST', body })
			} as unknown as Parameters<(typeof actions)['saveLeft']>[0]);
		};
		return { page, press, document: (await page()).id };
	}

	const world = async (who: Account) =>
		(await db.select().from(universe).where(eq(universe.id, who.universeId)))[0]!;
	const entries = (who: Account) =>
		db.select().from(entity).where(eq(entity.universeId, who.universeId));

	it('is kept as a rules page in one press, and taken back', async () => {
		const who = await account();
		const { page, press, document } = await left(who);

		await press('saveLeft', { document, as: 'rules' });

		expect(await pagesOf(who)).toMatchObject([{ title: 'Fog', origin: 'import' }]);
		expect((await page()).saved).toMatchObject({ as: 'rules' });
		// A second press must leave it one page that the undo still takes back.
		await press('saveLeft', { document, as: 'rules' });

		await press('unsaveLeft', { document });
		expect(await pagesOf(who)).toEqual([]);
		expect((await page()).saved).toBeNull();
	});

	it('becomes an entry in one press, with what it hides still hidden', async () => {
		const who = await account();
		const { page, press, document } = await left(who);

		await press('saveLeft', { document, as: 'entry' });
		await press('saveLeft', { document, as: 'entry' });

		const made = await entries(who);
		expect(checks).not.toHaveBeenCalled();
		expect(made.map((one) => one.name)).toEqual(['Fog']);
		expect(made[0]!.body).toContain('five paces');
		expect(made[0]!.body).toMatch(/:::gmnote\n(?:.*\n)*?The keeper lies about it\./);
		expect((await page()).saved).toMatchObject({ as: 'entry', at: made[0]!.slug });

		await press('unsaveLeft', { document });
		expect(await entries(who)).toEqual([]);
	});
});
