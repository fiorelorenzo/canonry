/** LOR-2261: where the small picture of an entry's cover is served to its members. */
import { resolve } from '$app/paths';

export function coverUrl(universe: string, slug: string, cover: string | null): string | null {
	return cover === null ? null : `${resolve(`w/${universe}/e/${slug}/media/${cover}`)}?size=thumb`;
}
