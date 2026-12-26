import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { DocumentExpectation, RenderedFile, Renderer, WorldEntity, WorldEntityType } from '../types.js';
import { relationKey } from '../types.js';
import { worldV1 } from '../valdoria-reach.js';

/** A 1x1 transparent PNG, used only if a world entity names an image file that has not
 * been generated yet in packages/bench/corpus/assets/ (that folder is DocRenderers'
 * own - we only read from it, never write into it). A real render of the finished
 * corpus never hits this fallback; it exists so this renderer can be exercised on its
 * own before the asset set is complete. */
const PLACEHOLDER_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
	'base64'
);

const ASSETS_DIR = fileURLToPath(new URL('../../../corpus/assets/', import.meta.url));

async function readAsset(file: string): Promise<Uint8Array> {
	try {
		return await readFile(ASSETS_DIR + file);
	} catch {
		return PLACEHOLDER_PNG;
	}
}

// Kanka's own `type_id` and folder per module (`EntityTypeCode`), the subset
// playbooks/kanka.md's table maps onto a Canonry type.
const KANKA_MODULES: Record<WorldEntityType, { folder: string; typeId: number }> = {
	character: { folder: 'characters', typeId: 1 },
	place: { folder: 'locations', typeId: 3 },
	faction: { folder: 'organisations', typeId: 4 },
	item: { folder: 'items', typeId: 5 },
	event: { folder: 'events', typeId: 7 },
	session: { folder: 'journals', typeId: 11 }
};

function escapeHtml(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function paragraphs(text: string): string[] {
	return text
		.split(/\n\n+/)
		.map((p) => p.trim())
		.filter((p) => p.length > 0);
}

/** Kanka stores `entry` as HTML and writes a mention of another entry as `[entity:id]`, so the
 * source world's `[[Name]]` becomes one (its own words kept when they are not the name). */
function entryHtml(entity: WorldEntity, idOfName: (name: string) => number | undefined): string {
	const html = (text: string) =>
		escapeHtml(text).replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, name: string, alias) => {
			const id = idOfName(name);
			if (id === undefined) return alias ?? name;
			return alias ? `[entity:${id}|${alias}]` : `[entity:${id}]`;
		});
	const parts: string[] = [];
	for (const p of paragraphs(entity.lead)) parts.push(`<p>${html(p)}</p>`);
	for (const section of entity.sections) {
		parts.push(`<h2>${escapeHtml(section.heading)}</h2>`);
		for (const p of paragraphs(section.body)) parts.push(`<p>${html(p)}</p>`);
	}
	return parts.join('\n');
}

export const renderKanka: Renderer = async (world) => {
	// Entity ids from a sorted slug list: same world in, same ids out. Kanka's `entity.id` is
	// unique across the campaign, the module's own `id` within its module. An entry keeps its id
	// from one export to the next, so what the first revision did not hold is numbered after it.
	const first = worldV1.entities.map((e) => e.slug).sort();
	const known = new Set(first);
	const sorted = [
		...first,
		...world.entities
			.map((e) => e.slug)
			.filter((slug) => !known.has(slug))
			.sort()
	];
	const entityIdOf = (slug: string): number => {
		const i = sorted.indexOf(slug);
		if (i === -1) throw new Error(`renderKanka: relation references unknown slug "${slug}"`);
		return 5000 + i + 1;
	};
	const idOfName = (name: string) => {
		const found = world.entities.find((e) => e.name === name || e.aliases.includes(name));
		return found && entityIdOf(found.slug);
	};

	const files: RenderedFile[] = [];
	const documents: DocumentExpectation[] = [];
	const images = new Set<string>();
	const json = (path: string, data: unknown) =>
		files.push({ path, bytes: new TextEncoder().encode(JSON.stringify(data, null, '\t') + '\n') });
	const record = (
		module: { folder: string; typeId: number },
		slug: string,
		childId: number,
		name: string,
		entity: Record<string, unknown>,
		isPrivate = false
	) => {
		const entityId = Number(entity.id);
		const path = `${module.folder}/${slug}_${entityId}.json`;
		json(path, {
			id: childId,
			name,
			is_private: isPrivate ? 1 : 0,
			entity: {
				entity_id: childId,
				type_id: module.typeId,
				name,
				is_private: isPrivate ? 1 : 0,
				is_attributes_private: 0,
				relationships: [],
				posts: [],
				...entity
			}
		});
		return path;
	};

	json('campaign.json', { id: 1, name: world.name, locale: 'en-US' });
	json('info.json', { kanka_version: '3.0', export_version: '3.0' });

	// The one character deliberately marked private: imported for the GM alone.
	const privateSlug = world.entities
		.filter((e) => e.type === 'character')
		.map((e) => e.slug)
		.sort()[0];

	const childIds = new Map<string, number>();
	for (const entity of [...world.entities].sort((a, b) => a.slug.localeCompare(b.slug))) {
		const module = KANKA_MODULES[entity.type];
		const childId = (childIds.get(module.folder) ?? 0) + 1;
		childIds.set(module.folder, childId);
		const entityId = entityIdOf(entity.slug);
		let imagePath: string | null = null;
		if (entity.image) {
			imagePath = `entities/${entity.image.file}`;
			if (!images.has(imagePath)) {
				images.add(imagePath);
				files.push({ path: imagePath, bytes: await readAsset(entity.image.file) });
			}
		}
		const outgoing = world.relations.filter((r) => r.from === entity.slug);
		const path = record(
			module,
			entity.slug,
			childId,
			entity.name,
			{
				id: entityId,
				type: entity.kankaSubtype ?? '',
				entry: entryHtml(entity, idOfName),
				image_path: imagePath,
				relationships: outgoing.map((r, at) => ({
					id: entityId * 100 + at,
					owner_id: entityId,
					target_id: entityIdOf(r.to),
					relation: r.label,
					visibility_id: 1
				}))
			},
			entity.slug === privateSlug
		);
		documents.push({
			sourcePath: path,
			expectEntities: [entity.slug],
			expectRelations: outgoing.map((r) => relationKey(r))
		});
	}

	// A stub a GM made and never filled in, and a note, which the playbook does not propose.
	record({ folder: 'characters', typeId: 1 }, 'unlabeled-contact', 900, 'Unlabeled Contact', {
		id: 5901,
		entry: null
	});
	record(
		{ folder: 'notes', typeId: 6 },
		'gm-housekeeping',
		1,
		'GM Housekeeping',
		{ id: 5902, entry: '<p>Reminder: reconcile faction gold totals before session 8.</p>' },
		true
	);
	documents[0]!.mustNotPropose = ['unlabeled-contact', 'gm-housekeeping'];

	return { playbook: 'kanka', files, documents };
};
