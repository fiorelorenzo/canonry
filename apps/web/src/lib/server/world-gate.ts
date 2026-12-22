/**
 * LOR-1661 (B341): the pages of a world are the GM side's, and a viewer reads `/p`. One gate in
 * `handle`, before any load, action or endpoint, asked of the route id: a route added under
 * these prefixes is covered without a line of its own.
 */
import { universeAccessBySlug } from '@canonry/db';
import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { messages } from '#lib/i18n/index.ts';
import { db } from './db.ts';

const GM_ROUTES = ['/w/[universe]', '/settings/export/[universe]'];

export async function refuseViewer(
	event: Pick<RequestEvent, 'route' | 'params' | 'locals' | 'request'>
): Promise<void> {
	const id = event.route.id;
	const slug = (event.params as { universe?: string }).universe;
	if (!slug || !id || !GM_ROUTES.some((route) => id === route || id.startsWith(`${route}/`)))
		return;
	// Signed out and not a member are each route's own 404.
	if (!event.locals.user) return;
	const access = await universeAccessBySlug(db(), slug, event.locals.user.id);
	if (access?.role !== 'viewer') return;

	const { method } = event.request;
	if (method === 'GET' || method === 'HEAD') redirect(303, `/p/${access.universe.slug}`);
	error(403, messages(event.locals.locale).entry.errors.viewerGmSide);
}
