/**
 * Who may reach a route at all, asked once in `handle` of the route id, before any load, action
 * or endpoint runs. A check in a layout's `load` is not a gate: a request for a page's data
 * alone (`__data.json?x-sveltekit-invalidated=...`) skips the layouts, which is how `/admin`
 * answered anyone (LOR-1967). A route added under these prefixes needs no line of its own.
 *
 * - `/admin`: staff, and a 404 for everyone else (`requireAdmin`).
 * - `/w/[universe]` and its export: the world's members, and the same 404 for a stranger, for
 *   nobody signed in and for a slug that does not exist. A viewer reads `/p` (LOR-1661, B341).
 */
import { universeAccessBySlug } from '@canonry/db';
import { error, isHttpError, redirect, type RequestEvent } from '@sveltejs/kit';
import { messages } from '#lib/i18n/index.ts';
import { requireAdmin } from './admin.ts';
import { db } from './db.ts';

const WORLD_ROUTES = ['/w/[universe]', '/settings/export/[universe]'];

/** No route matches it. */
const NOWHERE = '/404';

const under = (id: string, prefix: string) => id === prefix || id.startsWith(`${prefix}/`);

export async function gateRoute(
	event: Pick<RequestEvent, 'route' | 'params' | 'locals' | 'request'>
): Promise<void> {
	const id = event.route.id;
	if (!id) return;
	if (under(id, '/admin')) return requireAdmin(event);

	const slug = (event.params as { universe?: string }).universe;
	if (!slug || !WORLD_ROUTES.some((route) => under(id, route))) return;
	const access =
		event.locals.user && (await universeAccessBySlug(db(), slug, event.locals.user.id));
	if (!access) error(404, `no universe called "${slug}"`);
	if (access.role !== 'viewer') return;

	const { method } = event.request;
	if (method === 'GET' || method === 'HEAD') redirect(303, `/p/${access.universe.slug}`);
	error(403, messages(event.locals.locale).entry.errors.viewerGmSide);
}

/**
 * What a refused request is answered with. An error thrown in `handle` renders the framework's
 * bare page, which would also tell `/admin` from a path that does not exist, so somebody opening
 * a page gets the app's own 404: the one an unknown path renders. Data requests and endpoints
 * keep the thrown error.
 */
export async function refusalPage(
	event: Pick<RequestEvent, 'request' | 'isDataRequest' | 'fetch'>,
	refusal: unknown
): Promise<Response> {
	const opensPage =
		event.request.method === 'GET' &&
		!event.isDataRequest &&
		(event.request.headers.get('accept') ?? '').includes('text/html');
	if (!opensPage || !isHttpError(refusal, 404)) throw refusal;
	return event.fetch(NOWHERE, { headers: { accept: 'text/html' } });
}
