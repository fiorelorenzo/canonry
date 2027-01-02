/**
 * LOR-2287: the sidebar's live part, read again as the app is used. A POST also notes that an entry
 * was opened: from the page and not from its load, which a hovered link runs too. `handle` lets
 * only a world's owner and editors this far (`route-gate.ts`).
 */
import { error, json } from '@sveltejs/kit';
import { recordVisit, universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { shellLive } from '#lib/server/shell-live.ts';
import { DESK_COVER_COOKIE } from '#lib/theme.ts';
import type { RequestEvent } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const NO_STORE = { headers: { 'cache-control': 'no-store' } };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface Member {
	userId: string;
	universeId: string;
}

async function mine(event: RequestEvent): Promise<Member> {
	const { user } = event.locals;
	const access = user && (await universeAccessBySlug(db(), event.params.universe!, user.id));
	if (!access || access.role === 'viewer') error(404, 'No such world.');
	return { userId: user.id, universeId: access.universe.id };
}

const answer = async (event: RequestEvent, who: Member) =>
	json(
		await shellLive(db(), who, { covered: event.cookies.get(DESK_COVER_COOKIE) === '1' }),
		NO_STORE
	);

export const GET: RequestHandler = async (event) => answer(event, await mine(event));

export const POST: RequestHandler = async (event) => {
	const who = await mine(event);
	const body = (await event.request.json().catch(() => null)) as { opened?: unknown } | null;
	if (typeof body?.opened !== 'string' || !UUID.test(body.opened)) error(400, 'No entry.');
	await recordVisit(db(), { ...who, entityId: body.opened });
	return answer(event, who);
};
