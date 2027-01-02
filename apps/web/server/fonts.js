import { readdirSync } from 'node:fs';

/**
 * The faces keep one name, so a browser keeps them for a month and then asks again (LOR-2282).
 * Only a file that is there: a missing one may arrive with the next deploy.
 *
 * @param {import('node:http').Server} server
 * @param {string} directory where the build put them
 */
export function keepFonts(server, directory) {
	const faces = new Set(readdirSync(directory).map((name) => `/fonts/${name}`));
	server.prependListener('request', (request, response) => {
		if (faces.has(request.url?.split('?')[0] ?? '')) {
			response.setHeader('cache-control', 'public, max-age=2592000');
		}
	});
}
