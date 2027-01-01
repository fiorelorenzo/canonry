/**
 * What a phone is told when a wiki is put on its home screen (LOR-2273): the world's name, and
 * that it opens on the diary without the browser around it.
 */
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db.ts';
import { loadPublicUniverse } from '#lib/server/players.ts';
import manifest from '../../../../../static/manifest.webmanifest?raw';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const universe = await loadPublicUniverse(db(), params.universe);
	if (!universe) error(404, `No world called "${params.universe}"`);
	const start = `/p/${universe.slug}`;
	const { icons, background_color, theme_color, display } = JSON.parse(manifest) as Record<
		string,
		unknown
	>;
	return new Response(
		JSON.stringify({
			name: universe.name,
			short_name: universe.name,
			id: start,
			start_url: start,
			scope: start,
			display,
			background_color,
			theme_color,
			icons
		}),
		{ headers: { 'content-type': 'application/manifest+json' } }
	);
};
