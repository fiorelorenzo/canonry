/**
 * What travels in one file (LOR-2282): a phone pays for every file it asks for. A group holds only
 * what its pages need as a whole: one that took a module of another page's would be fetched for it.
 */

/** What any page runs on. */
export const FRAMEWORK =
	/node_modules[\\/](svelte|devalue|clsx|tailwind-merge|tailwind-variants)[\\/](?!.*node_modules)/;

/** The icons most pages share, which would be a file each. Icons alone: a group takes what its
 * modules import with it, and one of the app's own took Kit's runtime along. */
export const ICONS = /@lucide[\\/]svelte[\\/]/;

interface Chunk {
	type: string;
	name: string;
	imports: string[];
	moduleIds: string[];
}

/**
 * Fails the build when Kit's start script loads, with itself, a module that reads what the server
 * sent: it is told only once that script runs, so the version would be empty, every check for a
 * newer build would find one, and the public environment would be missing.
 */
export function keepKitLate() {
	return {
		name: 'keep-kit-late',
		generateBundle(this: { error(message: string): never }, _: unknown, bundle: object) {
			const chunks = bundle as Record<string, Chunk>;
			const queue = Object.keys(chunks).filter((file) => chunks[file]!.name === 'entry/start');
			for (const file of queue) {
				const early = chunks[file]!.moduleIds.find((id) =>
					/[\\/]kit[\\/]src[\\/]runtime[\\/]app[\\/]env[\\/]client\.js$/.test(id)
				);
				if (early) this.error(`${file} loads ${early} before Kit is told what it reads`);
				queue.push(...chunks[file]!.imports.filter((next) => !queue.includes(next)));
			}
		}
	};
}
