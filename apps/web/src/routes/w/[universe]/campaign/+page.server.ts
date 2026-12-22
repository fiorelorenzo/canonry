/**
 * `/w/[universe]/campaign` (LOR-1599): the sessions as the spine, each with what changed in
 * it (RD14), beside the tree of one work's scenes. `?work=` picks the work. The next session
 * can be brought to the table from here.
 */
import { error, fail, redirect } from '@sveltejs/kit';
import {
	createEntity,
	createWork,
	createWorkNode,
	inArray,
	listWorksForUniverse,
	universeAccessBySlug,
	workBySlug,
	workNodeTree
} from '@canonry/db';
import { entity, type WorkNodeKind, type WorkType } from '@canonry/db/schema';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import { db } from '#lib/server/db.ts';
import { scheduleEntityIndexJob } from '#lib/server/jobs/index.ts';
import { sessionDiaries, tableTarget } from './_server/campaign.js';
import type { Actions, PageServerLoad } from './$types';

const WORK_TYPES: WorkType[] = ['oneshot', 'module', 'campaign', 'story', 'novel'];
const WORK_NODE_KINDS: WorkNodeKind[] = ['act', 'chapter', 'scene', 'encounter'];
const EXCERPT_LENGTH = 220;

function isWorkType(value: FormDataEntryValue | null): value is WorkType {
	return typeof value === 'string' && (WORK_TYPES as string[]).includes(value);
}

function isWorkNodeKind(value: FormDataEntryValue | null): value is WorkNodeKind {
	return typeof value === 'string' && (WORK_NODE_KINDS as string[]).includes(value);
}

/** The first paragraph that is prose, cut at a word. */
function excerptOf(body: string): string {
	const paragraph =
		stripMentionSyntax(body)
			.split('\n')
			.map((line) => line.trim())
			.find((line) => line !== '' && !line.startsWith('#') && !line.startsWith(':::')) ?? '';
	if (paragraph.length <= EXCERPT_LENGTH) return paragraph;
	return `${paragraph.slice(0, paragraph.lastIndexOf(' ', EXCERPT_LENGTH))}…`;
}

export const load: PageServerLoad = async ({ parent, url, locals }) => {
	const { current, membershipRole } = await parent();
	const conn = db();
	const [works, target] = await Promise.all([
		listWorksForUniverse(conn, current.id),
		tableTarget(conn, current.id)
	]);

	const selected =
		works.find((work) => work.slug === url.searchParams.get('work')) ??
		works.find((work) => work.type === 'campaign') ??
		works[0] ??
		null;

	const [tree, diaries, bodies] = await Promise.all([
		selected ? workNodeTree(conn, selected.id) : [],
		sessionDiaries(conn, current.id, target.sessions, locals.locale),
		target.sessions.length === 0
			? []
			: conn
					.select({ id: entity.id, body: entity.body })
					.from(entity)
					.where(
						inArray(
							entity.id,
							target.sessions.map((session) => session.id)
						)
					)
	]);
	const bodyOf = new Map(bodies.map((row) => [row.id, row.body]));

	return {
		works: works.map(({ id, name, slug, type, status }) => ({ id, name, slug, type, status })),
		selected: selected && {
			name: selected.name,
			slug: selected.slug,
			type: selected.type,
			status: selected.status,
			summary: selected.summary
		},
		tree,
		canWrite: membershipRole !== 'viewer',
		running: target.running,
		next: target.next,
		lastPlace: target.lastPlace,
		places: target.places,
		// Newest first: what is coming, then what was played.
		sessions: target.sessions.toReversed().map((session) => ({
			...session,
			played: target.playedOn.has(session.id),
			playedOn: target.playedOn.get(session.id) ?? null,
			excerpt: excerptOf(bodyOf.get(session.id) ?? ''),
			diary: diaries.get(session.id) ?? null
		}))
	};
};

async function writer(locals: App.Locals, universeSlug: string) {
	if (!locals.user) error(404, `No universe named "${universeSlug}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, universeSlug, locals.user.id);
	if (!access) error(404, `No universe named "${universeSlug}"`);
	if (access.role === 'viewer') error(403, 'Viewers cannot edit a work');
	return { conn, access: { ...access, userId: locals.user.id } };
}

const errorsFor = (locale: Locale) => messages(locale).works.errors;

export const actions: Actions = {
	/** A session is an entry, numbered by the database; this is the one place that makes one. */
	newSession: async ({ params, locals }) => {
		const { conn, access } = await writer(locals, params.universe);
		const { sessions } = await tableTarget(conn, access.universe.id);
		const number = (sessions.at(-1)?.ordinal ?? 0) + 1;
		const created = await createEntity(conn, {
			universeId: access.universe.id,
			type: 'session',
			name: messages(locals.locale).campaign.sessionName(number)
		});
		scheduleEntityIndexJob({
			universeId: access.universe.id,
			entityId: created.id,
			entityName: created.name,
			userId: access.userId,
			locale: locals.locale
		});
		redirect(303, `/w/${params.universe}/campaign`);
	},

	create: async ({ request, params, locals }) => {
		const { conn, access } = await writer(locals, params.universe);
		const form = await request.formData();
		const name = form.get('name');
		const type = form.get('type');
		const summary = form.get('summary');
		if (typeof name !== 'string' || name.trim().length === 0) {
			return fail(400, { form: 'work', message: errorsFor(locals.locale).workNeedsName });
		}
		if (!isWorkType(type)) {
			return fail(400, { form: 'work', message: errorsFor(locals.locale).pickWorkType });
		}

		const work = await createWork(conn, {
			universeId: access.universe.id,
			type,
			name: name.trim(),
			summary: typeof summary === 'string' ? summary.trim() : undefined
		});

		redirect(303, `/w/${params.universe}/campaign?work=${work.slug}`);
	},

	createNode: async ({ request, params, locals }) => {
		const { conn, access } = await writer(locals, params.universe);
		const form = await request.formData();
		const slug = form.get('work');
		const work = typeof slug === 'string' ? await workBySlug(conn, access.universe.id, slug) : null;
		if (!work) error(404, 'No such work');

		const title = form.get('title');
		const kind = form.get('kind');
		if (typeof title !== 'string' || title.trim().length === 0) {
			return fail(400, { form: 'node', message: errorsFor(locals.locale).nodeNeedsTitle });
		}
		if (!isWorkNodeKind(kind)) {
			return fail(400, { form: 'node', message: errorsFor(locals.locale).pickNodeKind });
		}

		const node = await createWorkNode(conn, {
			workId: work.id,
			parentId: null,
			kind,
			title: title.trim()
		});

		redirect(303, `/w/${params.universe}/works/${work.slug}/${node.id}`);
	}
};
