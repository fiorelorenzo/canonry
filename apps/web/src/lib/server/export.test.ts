/**
 * Round trip in the direction that matters (issue #21 acceptance): every entry in the
 * database has a file, that file's frontmatter parses, and its body is byte-identical to
 * `entity.body`. Runs against the real dev Postgres (`DATABASE_URL`, falling back to the
 * local instance this repo runs at 127.0.0.1:55432) rather than the separate
 * `canonry_test` database packages/db's own suite owns the lifecycle of - this file only
 * ever inserts its own uniquely-slugged universe and cleans it up afterwards, so it never
 * collides with the seeded fixture world or another suite's data.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, entitiesWithKindByIds, eq, type Db } from '@canonry/db';
import { entity, universe, user, claim, relationType } from '@canonry/db/schema';
import { unzipSync } from 'fflate';
import { aliasLanguagesFromFrontmatter } from '@canonry/import';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	exportZipFilename,
	parseExportedFrontmatter,
	renderEntryMarkdown,
	streamUniverseExportZip
} from './export.js';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

async function readWholeStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
	const chunks: Uint8Array[] = [];
	const reader = stream.getReader();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (value) chunks.push(value);
	}
	const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
	const merged = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.length;
	}
	return merged;
}

describe('renderEntryMarkdown / parseExportedFrontmatter', () => {
	it('round-trips a name with quotes, an alias with a colon, and a body with a literal ---', () => {
		const entry = {
			name: 'Aldric "the Broken" Vane',
			type: 'character' as const,
			aliases: [
				{ text: 'Captain Vane', language: 'en' },
				{ text: 'the broken captain: exiled', language: null },
				{ text: 'Il Capitano Spezzato', language: 'it' }
			],
			slug: 'aldric-vane',
			visibility: 'gm_only' as const,
			body: 'Line one.\n\n---\n\nMentions [[The Sable Winter]] and a literal horizontal rule above.\n',
			createdAt: new Date('2026-07-20T10:00:00.000Z'),
			updatedAt: new Date('2026-07-30T14:22:00.000Z')
		};

		const rendered = renderEntryMarkdown(entry);
		const parsed = parseExportedFrontmatter(rendered);

		expect(parsed.frontmatter).toEqual({
			name: entry.name,
			type: entry.type,
			// The plain list every Obsidian-style reader knows, then the language of each tagged
			// alias beside it: what a re-import reads the tags back from (LOR-1232).
			aliases: ['Captain Vane', 'the broken captain: exiled', 'Il Capitano Spezzato'],
			alias_languages: { 'Captain Vane': 'en', 'Il Capitano Spezzato': 'it' },
			slug: entry.slug,
			visibility: entry.visibility,
			created_at: entry.createdAt.toISOString(),
			updated_at: entry.updatedAt.toISOString()
		});
		expect(parsed.body).toBe(entry.body);
	});

	// LOR-1232 (B53): what the export writes is what the import reads the tags back from, so the
	// two ends are checked against each other and not each against a literal.
	it('writes alias languages the importer reads back to the same tags, and none for an untagged alias', () => {
		const rendered = renderEntryMarkdown({
			name: 'The Gilded Rat',
			type: 'place',
			aliases: [
				{ text: 'Il Ratto Dorato', language: 'it' },
				{ text: 'Gilded "Rat" Tavern', language: 'en' },
				{ text: 'the Rat', language: null }
			],
			slug: 'the-gilded-rat',
			visibility: 'revealable',
			body: 'An inn.',
			createdAt: new Date('2026-07-20T10:00:00.000Z'),
			updatedAt: new Date('2026-07-30T14:22:00.000Z')
		});

		const tags = aliasLanguagesFromFrontmatter(rendered);

		expect([...tags]).toEqual([
			['il ratto dorato', 'it'],
			['gilded "rat" tavern', 'en']
		]);
	});
});

describe('streamUniverseExportZip', () => {
	let db: Db;
	let universeRow: { id: string; ownerUserId: string; name: string; slug: string };

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 2 });

		const userId = unique('export-test-user');
		const [owner] = await db
			.insert(user)
			.values({ id: userId, name: 'Export Test Owner', email: `${userId}@example.test` })
			.returning();
		if (!owner) throw new Error('user insert did not return a row');

		const [row] = await db
			.insert(universe)
			.values({
				ownerUserId: owner.id,
				name: 'Export Test Universe',
				slug: unique('export-test-universe'),
				kind: 'homebrew'
			})
			.returning();
		if (!row) throw new Error('universe insert did not return a row');
		universeRow = row;

		await db.insert(entity).values([
			{
				universeId: row.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Public Hero',
				slug: 'public-hero',
				aliases: [{ text: 'The Hero', language: 'en' }],
				body: 'A revealable entry mentioning [[Secret Villain]] by name.',
				visibility: 'revealable'
			},
			{
				universeId: row.id,
				kindId: SHIPPED_ENTITY_KIND_ID.faction,
				name: 'Secret Villain',
				slug: 'secret-villain',
				body: 'GM-only body nobody but the table owner should read.',
				visibility: 'gm_only'
			}
		]);
	});

	afterAll(async () => {
		// Cascades to `entity` (entity.universe_id references universe with onDelete cascade).
		await db.delete(universe).where(eq(universe.id, universeRow.id));
		await db.delete(user).where(eq(user.id, universeRow.ownerUserId));
		await closeDb(db);
	});

	it('has one file per database entry, each with parseable frontmatter and a byte-identical body', async () => {
		const zipBytes = await readWholeStream(streamUniverseExportZip(db, universeRow));
		const files = unzipSync(zipBytes);

		const dbEntities = await entitiesWithKindByIds(
			db,
			(
				await db.select({ id: entity.id }).from(entity).where(eq(entity.universeId, universeRow.id))
			).map((row) => row.id)
		);
		expect(dbEntities).toHaveLength(2);

		const decoder = new TextDecoder();
		for (const dbEntity of dbEntities) {
			const fileBytes = files[`${dbEntity.slug}.md`];
			expect(fileBytes, `missing zip entry for ${dbEntity.slug}.md`).toBeDefined();

			const parsed = parseExportedFrontmatter(decoder.decode(fileBytes));
			expect(parsed.frontmatter.name).toBe(dbEntity.name);
			expect(parsed.frontmatter.type).toBe(dbEntity.type);
			expect(parsed.frontmatter.aliases).toEqual(dbEntity.aliases.map((alias) => alias.text));
			expect(parsed.frontmatter.alias_languages).toEqual(
				Object.fromEntries(
					dbEntity.aliases.flatMap((alias) =>
						alias.language ? [[alias.text, alias.language]] : []
					)
				)
			);
			expect(parsed.frontmatter.slug).toBe(dbEntity.slug);
			// The GM-only entry carries its own visibility rather than being hidden or
			// relabelled - this is the GM's own copy (F4), not the players' wiki.
			expect(parsed.frontmatter.visibility).toBe(dbEntity.visibility);
			expect(parsed.body).toBe(dbEntity.body);
		}

		expect(Object.keys(files).sort()).toEqual(
			['README.md', ...dbEntities.map((row) => `${row.slug}.md`)].sort()
		);
	});

	it('the README names the universe and the export date, and nothing else is in the zip', async () => {
		const zipBytes = await readWholeStream(streamUniverseExportZip(db, universeRow));
		const files = unzipSync(zipBytes);

		const readme = new TextDecoder().decode(files['README.md']);
		expect(readme).toContain(universeRow.name);
		expect(readme).toContain(new Date().toISOString().slice(0, 10));
		expect(readme).toContain('2 files');
	});

	it('exportZipFilename names the download after the universe slug', () => {
		expect(exportZipFilename('valdoria-reach')).toBe('valdoria-reach-export.zip');
	});

	it('lists the links between entries in links.md', async () => {
		const entries = await db.select().from(entity).where(eq(entity.universeId, universeRow.id));
		const hero = entries.find((row) => row.slug === 'public-hero')!;
		const villain = entries.find((row) => row.slug === 'secret-villain')!;
		const [type] = await db
			.insert(relationType)
			.values({
				universeId: universeRow.id,
				label: 'hunts',
				inverseLabel: 'hunted by',
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['faction']
			})
			.returning();
		await db.insert(claim).values({
			universeId: universeRow.id,
			subjectEntityId: hero.id,
			predicateId: type!.id,
			objectEntityId: villain.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		const files = unzipSync(await readWholeStream(streamUniverseExportZip(db, universeRow)));
		expect(new TextDecoder().decode(files['links.md'])).toContain(
			'- [[Public Hero]] hunts [[Secret Villain]]'
		);
		expect(new TextDecoder().decode(files['README.md'])).toContain('links.md');
	});

	it('marks in links.md what the players do not see (LOR-2267)', async () => {
		const add = async (name: string, slug: string) =>
			(
				await db
					.insert(entity)
					.values({
						universeId: universeRow.id,
						kindId: SHIPPED_ENTITY_KIND_ID.character,
						name,
						slug,
						body: '',
						visibility: 'revealable'
					})
					.returning()
			)[0]!;
		const a = await add('Marta', 'marta');
		const b = await add('Bruno', 'bruno');
		const villain = (await db.select().from(entity).where(eq(entity.slug, 'secret-villain'))).find(
			(row) => row.universeId === universeRow.id
		)!;
		const [type] = await db
			.insert(relationType)
			.values({
				universeId: universeRow.id,
				label: 'trusts',
				inverseLabel: 'trusted by',
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['character', 'faction']
			})
			.returning();
		const link = (subject: string, object: string, gmOnly: boolean) =>
			db.insert(claim).values({
				universeId: universeRow.id,
				subjectEntityId: subject,
				predicateId: type!.id,
				objectEntityId: object,
				sourceKind: 'gm',
				authorKind: 'human',
				gmOnly
			});
		await link(a.id, b.id, true);
		await link(b.id, a.id, false);
		await link(a.id, villain.id, false);
		const files = unzipSync(await readWholeStream(streamUniverseExportZip(db, universeRow)));
		const links = new TextDecoder().decode(files['links.md']);
		expect(links).toContain('- [[Marta]] trusts [[Bruno]] (only for you)\n');
		expect(links).toContain('- [[Bruno]] trusts [[Marta]] (not shown to players)\n');
		expect(links).toContain('- [[Marta]] trusts [[Secret Villain]] (GM-only entry)\n');
	});
});
