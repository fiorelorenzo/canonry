/**
 * LOR-2287: the sidebar's live part. What a person opened is theirs: no other member and no viewer
 * sees it. A session started on one device shows on another, once, and stops showing when closed.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	createEntity,
	createWork,
	createWorkNode,
	deleteEntry,
	eq,
	inArray,
	renameEntity,
	type Db
} from '@canonry/db';
import { entity, universe, universeMember, user } from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ShellLive } from '#lib/components/shell/live.ts';
import { DESK_COVER_COOKIE } from '#lib/theme.ts';
import { testDatabaseUrl } from '../../../../test-database-url.js';
import { actions, load } from '../sessions/+page.server.js';
import type { PageData } from '../sessions/$types';
import { fileAction } from '../table/_server/deeds.js';
import { GET, POST } from './+server.js';

let db: Db;
const owner = `lor2287-owner-${randomUUID()}`;
const editor = `lor2287-editor-${randomUUID()}`;
const viewer = `lor2287-viewer-${randomUUID()}`;

beforeAll(async () => {
	db = createDb(testDatabaseUrl(), { max: 2 });
	await db
		.insert(user)
		.values([owner, editor, viewer].map((id) => ({ id, name: id, email: `${id}@example.test` })));
});

afterAll(async () => {
	await db.delete(universe).where(eq(universe.ownerUserId, owner));
	await db.delete(user).where(inArray(user.id, [owner, editor, viewer]));
	await closeDb(db);
});

async function world() {
	const slug = `lor2287-${randomUUID()}`;
	const [row] = await db
		.insert(universe)
		.values({ ownerUserId: owner, name: 'Valdoria', slug, kind: 'homebrew' })
		.returning();
	await db.insert(universeMember).values([
		{ universeId: row!.id, userId: editor, role: 'editor' },
		{ universeId: row!.id, userId: viewer, role: 'viewer' }
	]);
	return { id: row!.id, slug };
}

function event(
	slug: string,
	userId: string,
	{
		opened,
		covered = false,
		form
	}: {
		opened?: string;
		covered?: boolean;
		form?: Record<string, string>;
	} = {}
) {
	const url = new URL(`http://canonry.test/w/${slug}/shell`);
	const body = new FormData();
	for (const [name, value] of Object.entries(form ?? {})) body.set(name, value);
	return {
		params: { universe: slug },
		locals: { user: { id: userId }, locale: 'it' },
		url,
		cookies: { get: (name: string) => (covered && name === DESK_COVER_COOKIE ? '1' : undefined) },
		request: opened
			? new Request(url, { method: 'POST', body: JSON.stringify({ opened }) })
			: new Request(url, form ? { method: 'POST', body } : {})
	} as never;
}

const read = async (response: Response | Promise<Response>) =>
	(await (await response).json()) as ShellLive;
const names = (live: ShellLive) => live.recents.map((one) => one.name);

async function status(run: () => unknown) {
	try {
		await run();
		return 200;
	} catch (err) {
		if (isHttpError(err)) return err.status;
		throw err;
	}
}

describe('the entries opened lately', () => {
	it('are the person’s own, newest first, and no other member or viewer sees them', async () => {
		const { id, slug } = await world();
		const ilda = await createEntity(db, { universeId: id, type: 'character', name: 'Ilda' });
		const porto = await createEntity(db, { universeId: id, type: 'place', name: 'Porto' });
		await POST(event(slug, owner, { opened: ilda.id }));
		await POST(event(slug, owner, { opened: porto.id }));

		expect(names(await read(GET(event(slug, owner))))).toEqual(['Porto', 'Ilda']);
		expect(names(await read(GET(event(slug, editor))))).toEqual([]);
		expect(names(await read(POST(event(slug, editor, { opened: ilda.id }))))).toEqual(['Ilda']);
		expect(names(await read(GET(event(slug, owner))))).toEqual(['Porto', 'Ilda']);
		expect(await status(() => GET(event(slug, viewer)))).toBe(404);
		expect(await status(() => POST(event(slug, viewer, { opened: ilda.id })))).toBe(404);
	});

	it('follow a rename and a deletion, keep to their world and leave a covered screen', async () => {
		const here = await world();
		const there = await world();
		const ilda = await createEntity(db, { universeId: here.id, type: 'character', name: 'Ilda' });
		const gone = await createEntity(db, { universeId: here.id, type: 'item', name: 'Lanterna' });
		const far = await createEntity(db, { universeId: there.id, type: 'place', name: 'Altrove' });
		for (const opened of [ilda.id, gone.id, far.id]) {
			await POST(event(here.slug, owner, { opened }));
		}
		await renameEntity(db, {
			universeId: here.id,
			entityId: ilda.id,
			name: 'Ilda Ferri',
			authorUserId: owner
		});
		await deleteEntry(db, { universeId: here.id, entityId: gone.id });

		expect(names(await read(GET(event(here.slug, owner))))).toEqual(['Ilda Ferri']);
		expect(names(await read(GET(event(there.slug, owner))))).toEqual([]);
		expect(names(await read(GET(event(here.slug, owner, { covered: true }))))).toEqual([]);
	});
});

describe('a session being played', () => {
	const sessionsPage = async (slug: string, id: string, { covered = false } = {}) =>
		(await load({
			...(event(slug, owner, { covered }) as object),
			parent: async () => ({ current: { id, slug } })
		} as never)) as PageData;
	const press = async (slug: string, userId: string) => {
		try {
			await actions.play!(event(slug, userId, { form: { session: '', number: '1' } }));
		} catch {
			// The redirect to the desk.
		}
	};

	const deed = async (id: string, what: object) => {
		const live = await db.query.sessionContext.findFirst({
			where: (context, { and, eq, isNull }) =>
				and(eq(context.universeId, id), isNull(context.endedAt))
		});
		await fileAction(db, { universeId: id, userId: owner, locale: 'it' }, {
			id: randomUUID(),
			evening: live!.id,
			at: new Date().toISOString(),
			...what
		} as never);
	};

	it('is there to start again when closed with nothing done in it', async () => {
		const { id, slug } = await world();
		await press(slug, owner);
		await deed(id, { kind: 'end' });

		const after = await sessionsPage(slug, id);
		expect(after.card.session?.name).toBe('Sessione 1');
		expect(after.past).toEqual([]);
		await press(slug, owner);
		expect((await sessionsPage(slug, id)).card.session?.name).toBe('Sessione 1');
	});

	it('can be said not played, which is taken back', async () => {
		const { id, slug } = await world();
		const session = async (name: string) =>
			createEntity(db, { universeId: id, type: 'session', name });
		const one = await session('Uno');
		await session('Due');
		await press(slug, owner);
		await deed(id, { kind: 'note', text: 'Si parte.', aboutId: null });
		await deed(id, { kind: 'end' });
		expect((await sessionsPage(slug, id)).past).toMatchObject([{ name: 'Uno', played: true }]);

		const say = (action: 'unplayed' | 'replayed') =>
			actions[action]!(event(slug, owner, { form: { session: one.id } }));
		await say('unplayed');
		const without = await sessionsPage(slug, id);
		expect(without.card.session?.name).toBe('Uno');
		expect(without.past).toEqual([]);
		await say('replayed');
		expect((await sessionsPage(slug, id)).past.map((row) => row.name)).toEqual(['Uno']);
	});

	it('shows nothing of the GM’s on a covered screen', async () => {
		const { id, slug } = await world();
		for (const [name, body] of [
			['Il tradimento di Ilda', 'Ilda vende la lanterna.'],
			['La notte', 'Nessuno dorme.'],
			['La fuga', 'Il porto brucia.']
		] as const) {
			const made = await createEntity(db, { universeId: id, type: 'session', name });
			await db.update(entity).set({ body }).where(eq(entity.id, made.id));
		}
		await press(slug, owner);
		await deed(id, { kind: 'stopped', text: 'Davanti al faro.' });
		await deed(id, { kind: 'end' });
		const work = await createWork(db, {
			universeId: id,
			type: 'campaign',
			name: 'La congiura',
			summary: 'Il duca muore.'
		});
		await createWorkNode(db, { workId: work.id, parentId: null, kind: 'scene', title: 'Veleno' });

		const shown = JSON.stringify(await sessionsPage(slug, id));
		const covered = await sessionsPage(slug, id, { covered: true });
		const said = JSON.stringify(covered);
		for (const secret of [
			'Il tradimento di Ilda',
			'La fuga',
			'Ilda vende',
			'Il porto brucia',
			'Davanti al faro',
			'La congiura',
			'Il duca muore',
			'Veleno'
		]) {
			expect(shown, secret).toContain(secret);
		}
		for (const secret of ['Ilda', 'La fuga', 'porto', 'faro', 'congiura', 'duca', 'Veleno']) {
			expect(said, secret).not.toContain(secret);
		}
		expect(covered.past.map((row) => row.name)).toEqual(['Sessione 1']);
		expect(covered.card.session?.name).toBe('Sessione 2');
	});

	it('shows on every device, stands once on its page, and counts as played once closed', async () => {
		const { id, slug } = await world();
		expect((await read(GET(event(slug, owner)))).runningSince).toBeNull();

		await press(slug, owner);
		const since = (await read(GET(event(slug, editor)))).runningSince;
		expect(since).not.toBeNull();
		// Pressed again on a second device: the same session.
		await press(slug, editor);
		expect((await read(GET(event(slug, owner)))).runningSince).toBe(since);

		const playing = await sessionsPage(slug, id);
		expect(playing.card.session?.name).toBe('Sessione 1');
		expect(playing.card.playing).not.toBeNull();
		expect([...playing.upcoming, ...playing.past]).toEqual([]);

		await deed(id, { kind: 'mark', label: 'Qui' });
		await deed(id, { kind: 'end' });

		expect((await read(GET(event(slug, editor)))).runningSince).toBeNull();
		const after = await sessionsPage(slug, id);
		expect(after.past.map((one) => one.name)).toEqual(['Sessione 1']);
		expect(after.card).toMatchObject({ session: null, number: 2, first: false, playing: null });
	});
});
