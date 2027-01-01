/**
 * The read tools against a real Postgres, called the way the Loremaster calls them: through
 * `toAiSdkTools`, so every call crosses the adapter's schema parsing. `search_canon` has its own
 * file because it needs points and a `model_config` row.
 */
import {
	and,
	closeDb,
	eq,
	inArray,
	revealClaimLive,
	revealEntityLive,
	type Db,
	newText,
	revealChosen,
	revealOffer
} from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	claim,
	entity,
	entityKind,
	entryReading,
	proposal,
	relationType,
	revelation
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toAiSdkTools } from './adapters/ai-sdk.js';
import type { Caller, ToolContext } from './context.js';
import { READ_TOOLS } from './registry.js';
import { ToolError } from './tool.js';
import { openTestDb } from './test-db.js';
import { SECRET_SENTENCE, contextFor, seedWorld, type World, unique } from './test-fixtures.js';

let db: Db;
let world: World;

beforeAll(async () => {
	db = openTestDb();
	world = await seedWorld(db);
});

afterAll(async () => {
	await closeDb(db);
});

/** One call through the AI SDK adapter, the way a chat step would make it. */
async function call(ctx: ToolContext, name: string, input: unknown): Promise<any> {
	const tool = toAiSdkTools(READ_TOOLS, ctx)[name];
	if (!tool?.execute) throw new Error(`no executable tool "${name}"`);
	return tool.execute(input as never, { toolCallId: 'test', messages: [] } as never);
}

async function refusal(promise: Promise<unknown>): Promise<ToolError> {
	const err = await promise.then(
		() => undefined,
		(e: unknown) => e
	);
	expect(err).toBeInstanceOf(ToolError);
	return err as ToolError;
}

const gm = () => contextFor(world, 'owner');
const editor = () => contextFor(world, 'editor');
const viewer = () => contextFor(world, 'viewer');

describe('get_entry', () => {
	it('gives the GM the whole text, secret block included', async () => {
		const result = await call(gm(), 'get_entry', { entry: world.e.aldric });
		expect(result.status).toBe('full');
		expect(result.entry).toMatchObject({
			id: world.e.aldric,
			name: 'Aldric Vane',
			kind: 'character',
			aliases: [{ text: 'Captain Vane', language: 'en' }],
			visibility: 'revealable'
		});
		expect(result.entry.body).toContain(SECRET_SENTENCE);
		expect(result.entry.body).toContain('[[Ashen Ledger]]');
	});

	it('finds an entry by slug as well as by id, and a GM-only entry for an editor', async () => {
		const byId = await call(editor(), 'get_entry', { entry: world.e.vault });
		expect(byId.entry.visibility).toBe('gm_only');
		const byslug = await call(editor(), 'get_entry', { entry: byId.entry.slug });
		expect(byslug.entry.id).toBe(world.e.vault);
	});

	it('takes an entry by its name, and refuses a name two entries go by, listing their slugs', async () => {
		const own = await seedWorld(db);
		const ownGm = () => contextFor(own, 'owner');
		const byName = await call(ownGm(), 'get_entry', { entry: 'the gilded rat' });
		expect(byName.entry.id).toBe(own.e.rat);

		const [vault, rat] = await Promise.all(
			[own.e.vault, own.e.rat].map((id) => call(ownGm(), 'get_entry', { entry: id }))
		);
		await db
			.update(entity)
			.set({ aliases: [{ text: 'The Old Place', language: null }] })
			.where(inArray(entity.id, [own.e.vault, own.e.rat]));

		const shared = await refusal(call(ownGm(), 'get_entry', { entry: 'The Old Place' }));
		expect(shared.message).toContain(vault.entry.slug);
		expect(shared.message).toContain(rat.entry.slug);

		// A name beats another entry's alias, however old that entry is.
		await db.update(entity).set({ name: 'The Old Place' }).where(eq(entity.id, own.e.rat));
		const named = await call(ownGm(), 'get_entry', { entry: 'The Old Place' });
		expect(named.entry.id).toBe(own.e.rat);
	});

	it("shows a viewer the players' view: the body without its secret, a gap for an undiscovered entry, nothing for a GM-only one", async () => {
		const full = await call(viewer(), 'get_entry', { entry: world.e.aldric });
		expect(full.status).toBe('full');
		expect(full.entry.body).toContain('dismissed from the Harbour Watch');
		expect(full.entry.body).not.toContain(SECRET_SENTENCE);
		expect(full.entry.body).not.toContain(':::secret');

		const gap = await call(viewer(), 'get_entry', { entry: world.e.rat });
		// A gap is a name and a shipped kind: the GM's own `tavern` kind is revealed with the entry.
		expect(gap).toEqual({
			status: 'gap',
			entry: { id: world.e.rat, slug: expect.any(String), name: 'The Gilded Rat', kind: 'place' }
		});
		expect(JSON.stringify(gap)).not.toContain('Lantern Quarter');
		expect(JSON.stringify(gap)).not.toContain('100% Rat');

		const hidden = await refusal(call(viewer(), 'get_entry', { entry: world.e.vault }));
		const missing = await refusal(call(viewer(), 'get_entry', { entry: 'no-such-entry' }));
		expect(hidden.code).toBe('not_found');
		// A GM-only entry answers exactly as one that does not exist.
		expect(hidden.message.replace(world.e.vault, 'X')).toBe(
			missing.message.replace('no-such-entry', 'X')
		);
	});

	it('never reaches an entry of another universe', async () => {
		const err = await refusal(call(gm(), 'get_entry', { entry: world.foreignEntryId }));
		expect(err.code).toBe('not_found');
	});

	it('rejects an input its schema refuses', async () => {
		const err = await refusal(call(gm(), 'get_entry', { entry: '' }));
		expect(err.code).toBe('invalid_input');
	});
});

describe('revealed means the players have discovered it', () => {
	it('says so for the GM too, who can read an undiscovered entry in full', async () => {
		const cairn = await call(gm(), 'get_entry', { entry: world.e.cairn });
		expect(cairn.status).toBe('full');
		expect(cairn.entry.revealed).toBe(false);
		expect(cairn.entry.body).toContain('fishing village');
		const aldric = await call(gm(), 'get_entry', { entry: world.e.aldric });
		expect(aldric.entry.revealed).toBe(true);
		const list = await call(gm(), 'list_entries', {});
		const flags = Object.fromEntries(
			list.entries.map((e: { name: string; revealed: boolean }) => [e.name, e.revealed])
		);
		expect(flags['Aldric Vane']).toBe(true);
		expect(flags['Cairnmouth']).toBe(false);
	});
});

describe('list_entries', () => {
	it('lists every entry to the GM by name, GM-only and sessions included', async () => {
		const result = await call(gm(), 'list_entries', {});
		const names = result.entries.map((e: { name: string }) => e.name);
		expect(names).toEqual([
			'Aldric Vane',
			'Cairnmouth',
			'Harbour Watch',
			'Session 3',
			'Session 4',
			'The Gilded Rat',
			'The Hidden Vault',
			'Valdoria'
		]);
		expect(result.hasMore).toBe(false);
	});

	// LOR-1975: an entry nothing the players read names is not there for them at all.
	it('answers nothing about an entry players have not heard of', async () => {
		const [unheard] = await db
			.insert(entity)
			.values({
				universeId: world.universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'The Unspoken Stair',
				slug: unique('unspoken')
			})
			.returning();
		try {
			const listed = await call(viewer(), 'list_entries', { nameContains: 'Unspoken' });
			expect(listed.entries).toEqual([]);
			for (const reference of [unheard!.id, unheard!.slug, 'The Unspoken Stair']) {
				const refused = await refusal(call(viewer(), 'get_entry', { entry: reference }));
				const missing = await refusal(call(viewer(), 'get_entry', { entry: 'no-such-entry' }));
				expect(refused.code).toBe(missing.code);
				expect(refused.message.replace(reference, 'X')).toBe(
					missing.message.replace('no-such-entry', 'X')
				);
			}
		} finally {
			await db.delete(entity).where(eq(entity.id, unheard!.id));
		}
	});

	it("lists the players' view to a viewer: no GM-only entry, no session, undiscovered ones as a shipped kind", async () => {
		const result = await call(viewer(), 'list_entries', {});
		const byName = Object.fromEntries(result.entries.map((e: { name: string }) => [e.name, e]));
		expect(Object.keys(byName).sort()).toEqual([
			'Aldric Vane',
			'Cairnmouth',
			'Harbour Watch',
			'The Gilded Rat',
			'Valdoria'
		]);
		expect(byName['Aldric Vane']).toMatchObject({ kind: 'character', revealed: true });
		expect(byName['The Gilded Rat']).toMatchObject({ kind: 'place', revealed: false });
	});

	it('filters by kind through the hierarchy, and by name or alias', async () => {
		const places = await call(gm(), 'list_entries', { kind: 'place' });
		expect(places.entries.map((e: { name: string }) => e.name)).toEqual([
			'Cairnmouth',
			'The Gilded Rat',
			'The Hidden Vault',
			'Valdoria'
		]);
		const tavern = await call(gm(), 'list_entries', { kind: 'tavern' });
		expect(tavern.entries.map((e: { name: string }) => e.name)).toEqual(['The Gilded Rat']);
		const byAlias = await call(gm(), 'list_entries', { nameContains: 'captain' });
		expect(byAlias.entries.map((e: { name: string }) => e.name)).toEqual(['Aldric Vane']);
		// A `%` in the text is a character, not a wildcard.
		const percent = await call(gm(), 'list_entries', { nameContains: '100%' });
		expect(percent.entries.map((e: { name: string }) => e.name)).toEqual(['The Gilded Rat']);
		const nothing = await call(gm(), 'list_entries', { nameContains: '%' });
		expect(nothing.entries.map((e: { name: string }) => e.name)).toEqual(['The Gilded Rat']);
	});

	it('pages: offset and limit walk the list once each and hasMore says when to stop', async () => {
		const first = await call(gm(), 'list_entries', { limit: 3 });
		expect(first.hasMore).toBe(true);
		const second = await call(gm(), 'list_entries', { limit: 3, offset: 3 });
		const third = await call(gm(), 'list_entries', { limit: 3, offset: 6 });
		expect(third.hasMore).toBe(false);
		const all = [...first.entries, ...second.entries, ...third.entries].map(
			(e: { id: string }) => e.id
		);
		expect(new Set(all).size).toBe(8);
	});
});

describe('what a non-GM cannot learn from how they ask', () => {
	it('does not match an undiscovered entry by an alias, but does a discovered one', async () => {
		// "The 100% Rat" is an alias of the undiscovered Gilded Rat; "Captain Vane" of Aldric, who is known.
		const hidden = await call(viewer(), 'list_entries', { nameContains: '100%' });
		expect(hidden.entries).toEqual([]);
		const known = await call(viewer(), 'list_entries', { nameContains: 'captain' });
		expect(known.entries.map((e: { name: string }) => e.name)).toEqual(['Aldric Vane']);
		// The GM matches both.
		const forGm = await call(gm(), 'list_entries', { nameContains: '100%' });
		expect(forGm.entries.map((e: { name: string }) => e.name)).toEqual(['The Gilded Rat']);
	});

	it('filters an undiscovered entry by its shipped kind only, and refuses a kind it cannot see', async () => {
		const err = await refusal(call(viewer(), 'list_entries', { kind: 'tavern' }));
		expect(err.code).toBe('invalid_input');
		expect(err.message).toContain('Valid kind keys: ');
		expect(err.message).not.toContain('tavern,');
		expect(err.message).toContain('place');
		const places = await call(viewer(), 'list_entries', { kind: 'place' });
		expect(places.entries.map((e: { name: string }) => e.name)).toEqual([
			'Cairnmouth',
			'The Gilded Rat',
			'Valdoria'
		]);
	});

	it('filters by a custom kind only among the entries that revealed it', async () => {
		// Its own world, so the extra discovered tavern does not change the counts above.
		const other = await seedWorld(db);
		const [tavern] = await db
			.select({ id: entityKind.id })
			.from(entityKind)
			.where(and(eq(entityKind.universeId, other.universeId), eq(entityKind.key, 'tavern')));
		const [open] = await db
			.insert(entity)
			.values({
				universeId: other.universeId,
				slug: 'open-door',
				name: 'The Open Door',
				kindId: tavern!.id
			})
			.returning({ id: entity.id });
		await revealEntityLive(db, { universeId: other.universeId, entityId: open!.id });
		// "tavern" is now a kind the viewer can see, on one entry; the undiscovered Gilded Rat is
		// a tavern too and must not turn up under it.
		const result = await call(contextFor(other, 'viewer'), 'list_entries', { kind: 'tavern' });
		expect(result.entries.map((e: { name: string }) => e.name)).toEqual(['The Open Door']);
	});

	it('never lists a key the viewer cannot see when it refuses a bad one', async () => {
		// A kind: the Gilded Rat is an undiscovered tavern, so "tavern" is not a kind a viewer can name.
		const kind = await refusal(call(viewer(), 'list_entries', { kind: 'castle' }));
		expect(kind.code).toBe('invalid_input');
		expect(kind.message).toContain('castle');
		expect(kind.message).toContain('place');
		expect(kind.message).not.toContain('tavern');

		// A predicate: a custom one whose only claim has a GM-only subject, in its own world.
		const other = await seedWorld(db);
		const [custom] = await db
			.insert(relationType)
			.values({
				universeId: other.universeId,
				label: 'secretly serves',
				inverseLabel: 'secretly served by',
				cardinality: 'many_to_many',
				allowedFrom: ['place'],
				allowedTo: ['character']
			})
			.returning({ id: relationType.id, key: relationType.key });
		expect(custom!.key).toBe('secretly_serves');
		const [hidden] = await db
			.insert(claim)
			.values({
				universeId: other.universeId,
				subjectEntityId: other.e.vault,
				predicateId: custom!.id,
				objectEntityId: other.e.aldric,
				sourceKind: 'gm',
				authorKind: 'human'
			})
			.returning({ id: claim.id });
		// A record of a reveal whose subject is GM-only, which a reveal refuses to make now.
		await db.insert(revelation).values({
			universeId: other.universeId,
			kind: 'claim',
			claimId: hidden!.id,
			confirmedAt: new Date()
		});
		const probe = { entry: other.e.aldric, predicate: 'nope' };
		const viewerErr = await refusal(call(contextFor(other, 'viewer'), 'entity_claims', probe));
		expect(viewerErr.code).toBe('invalid_input');
		expect(viewerErr.message).toContain('member_of');
		expect(viewerErr.message).not.toContain('secretly_serves');
		const gmErr = await refusal(call(contextFor(other, 'owner'), 'entity_claims', probe));
		expect(gmErr.message).toContain('secretly_serves');
	});

	it('tells the GM which kinds and predicates exist when one is wrong', async () => {
		const kind = await refusal(call(gm(), 'list_entries', { kind: 'castle' }));
		expect(kind.code).toBe('invalid_input');
		expect(kind.message).toContain('tavern');
		const predicate = await refusal(
			call(gm(), 'entity_claims', { entry: world.e.aldric, predicate: 'rules' })
		);
		expect(predicate.code).toBe('invalid_input');
		expect(predicate.message).toContain('member_of');
		const many = await refusal(
			call(gm(), 'neighbours', { entry: world.e.aldric, predicates: ['member_of', 'rules'] })
		);
		expect(many.code).toBe('invalid_input');
	});
});

describe('entity_claims', () => {
	it('returns a claim with the sentence it was read from, its entry and its span (guardrail 3)', async () => {
		const result = await call(gm(), 'entity_claims', {
			entry: world.e.aldric,
			predicate: 'member_of'
		});
		expect(result.entry.id).toBe(world.e.aldric);
		expect(result.claims).toHaveLength(1);
		const [claim] = result.claims;
		expect(claim).toMatchObject({
			id: world.c.member,
			subject: { id: world.e.aldric, name: 'Aldric Vane', kind: 'character' },
			predicate: { key: 'member_of', label: 'member of', inverseLabel: 'has member' },
			object: { kind: 'entry', entry: { id: world.e.watch, kind: 'faction' } },
			evidence: {
				sourceKind: 'reading',
				authorKind: 'human',
				entry: { id: world.e.aldric },
				revisionId: world.aldricRevisionId,
				excerpt: 'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.'
			}
		});
		const { start, end } = claim.evidence.span;
		expect(end - start).toBe(claim.evidence.excerpt.length);
	});

	it('strips mention syntax from an excerpt but keeps the span of the raw text', async () => {
		const result = await call(gm(), 'entity_claims', {
			entry: world.e.aldric,
			predicate: 'statement'
		});
		const serves = result.claims.find((c: { id: string }) => c.id === world.c.statement);
		expect(serves.object).toEqual({
			kind: 'literal',
			value: 'serves the Ashen Ledger',
			lang: 'en'
		});
		expect(serves.evidence.excerpt).toBe('He now serves the Ashen Ledger.');
		expect(serves.evidence.span.end - serves.evidence.span.start).toBe(
			'He now serves the [[Ashen Ledger]].'.length
		);
	});

	it('gives a viewer neither the sentence nor its offsets, and not a value nobody wrote a sentence for', async () => {
		const result = await call(viewer(), 'entity_claims', {
			entry: world.e.aldric,
			predicate: 'member_of'
		});
		expect(result.claims[0].evidence).toMatchObject({
			sourceKind: 'reading',
			entry: { id: world.e.aldric },
			// The GM may have left the sentence out of what players read (LOR-1601).
			excerpt: null,
			span: null,
			revisionId: null
		});
		// The GM gets the offsets of the same claim.
		const forGm = await call(gm(), 'entity_claims', {
			entry: world.e.aldric,
			predicate: 'member_of'
		});
		expect(forGm.claims[0].evidence.span).not.toBeNull();

		// A revealed value the GM asserted, with no sentence behind it, is not a fact the players' wiki shows (B16).
		const watch = await call(viewer(), 'entity_claims', { entry: world.e.watch, direction: 'out' });
		expect(watch.claims.map((c: { id: string }) => c.id)).not.toContain(world.c.ring);
		const watchGm = await call(gm(), 'entity_claims', { entry: world.e.watch, direction: 'out' });
		expect(watchGm.claims.map((c: { id: string }) => c.id)).toContain(world.c.ring);
	});

	it('withholds a claim quoting an entry the players have not discovered, though neither end is hidden', async () => {
		const viewerSees = await call(viewer(), 'entity_claims', {
			entry: world.e.valdoria,
			direction: 'out'
		});
		expect(viewerSees.claims).toEqual([]);
		const gmSees = await call(gm(), 'entity_claims', {
			entry: world.e.valdoria,
			direction: 'out'
		});
		expect(gmSees.claims.map((c: { id: string }) => c.id)).toContain(world.c.fromCairnText);
	});

	it('names a claim with no sentence by its source and leaves the span empty', async () => {
		const result = await call(gm(), 'entity_claims', { entry: world.e.watch, direction: 'out' });
		expect(result.claims.map((c: { id: string }) => c.id)).toEqual([
			world.c.located,
			world.c.fromVaultText,
			world.c.ring
		]);
		expect(result.claims[0].evidence).toEqual({
			sourceKind: 'gm',
			authorKind: 'human',
			entry: null,
			revisionId: null,
			span: null,
			excerpt: null,
			proposalId: null
		});
		// The second one was read from the GM-only vault's text, and says so.
		expect(result.claims[1].evidence.entry).toMatchObject({ id: world.e.vault });

		// A viewer gets the first only: the second's evidence is in an entry they cannot read.
		const seen = await call(viewer(), 'entity_claims', { entry: world.e.watch, direction: 'out' });
		expect(seen.claims.map((c: { id: string }) => c.id)).toEqual([world.c.located]);
	});

	it("honours direction, returns only active claims, and labels predicates in the caller's locale", async () => {
		const into = await call({ ...gm(), locale: 'it' }, 'entity_claims', {
			entry: world.e.valdoria,
			direction: 'in'
		});
		const ids = into.claims.map((c: { id: string }) => c.id).sort();
		expect(ids).toEqual(
			[
				world.c.located,
				world.c.vault,
				world.c.vaultAsserted,
				world.c.fromVaultText,
				world.c.unrevealed
			].sort()
		);
		expect(into.claims[0].predicate).toMatchObject({ key: 'located_in', label: 'si trova in' });

		const out = await call(gm(), 'entity_claims', { entry: world.e.valdoria, direction: 'out' });
		expect(out.claims.map((c: { id: string }) => c.id)).toEqual([
			world.c.toVault,
			world.c.fromCairnText
		]);

		const all = await call(gm(), 'entity_claims', { entry: world.e.aldric });
		const allIds = all.claims.map((c: { id: string }) => c.id);
		expect(allIds).not.toContain(world.c.retracted);
		expect(allIds).not.toContain(world.c.superseded);
	});

	it('pages without repeating or skipping a claim', async () => {
		const first = await call(gm(), 'entity_claims', { entry: world.e.aldric, limit: 2 });
		expect(first.hasMore).toBe(true);
		const rest = await call(gm(), 'entity_claims', { entry: world.e.aldric, limit: 2, offset: 2 });
		expect(rest.hasMore).toBe(false);
		const ids = [...first.claims, ...rest.claims].map((c: { id: string }) => c.id);
		expect(ids.sort()).toEqual([world.c.member, world.c.statement, world.c.secret].sort());
	});

	it('shows a viewer only revealed claims whose evidence is not in a secret (guardrails 3 and 6)', async () => {
		const result = await call(viewer(), 'entity_claims', { entry: world.e.aldric });
		const ids = result.claims.map((c: { id: string }) => c.id).sort();
		expect(ids).toEqual([world.c.member, world.c.statement].sort());
		expect(JSON.stringify(result)).not.toContain('Drowned Concord');
		expect(JSON.stringify(result)).not.toContain('heir');
	});

	it('goes on showing a viewer what was revealed until the entry is revealed again', async () => {
		// Its own world, since it edits the entry.
		const other = await seedWorld(db);
		const read = async () =>
			(
				await call(contextFor(other, 'viewer'), 'entity_claims', { entry: other.e.aldric })
			).claims.map((c: { id: string }) => c.id);
		await db
			.update(entity)
			.set({ body: 'Rewritten since it was read.' })
			.where(eq(entity.id, other.e.aldric));
		expect(await read()).toContain(other.c.member);
		expect(
			await call(contextFor(other, 'viewer'), 'get_entry', { entry: other.e.aldric })
		).not.toHaveProperty('entry.body', 'Rewritten since it was read.');
		await revealChosen(db, {
			universeId: other.universeId,
			entityId: other.e.aldric,
			sessionEntityId: null,
			...newText((await revealOffer(db, other.universeId, other.e.aldric))!),
			claimIds: [],
			update: true
		});
		expect(await read()).not.toContain(other.c.member);
	});

	it('pages a viewer through what survives the fence check, not through what was withheld', async () => {
		const first = await call(viewer(), 'entity_claims', { entry: world.e.aldric, limit: 1 });
		expect(first.claims.map((c: { id: string }) => c.id)).toEqual([world.c.member]);
		expect(first.hasMore).toBe(true);
		const second = await call(viewer(), 'entity_claims', {
			entry: world.e.aldric,
			limit: 1,
			offset: 1
		});
		expect(second.claims.map((c: { id: string }) => c.id)).toEqual([world.c.statement]);
		// The secret claim is the third row in storage and is not there for a viewer to page to.
		expect(second.hasMore).toBe(false);
	});

	it('withholds a claim about a GM-only entry or never revealed from a viewer, and refuses an undiscovered entry', async () => {
		const valdoria = await call(viewer(), 'entity_claims', {
			entry: world.e.valdoria,
			direction: 'in'
		});
		// The vault claims are revealed but their subject is GM-only (and one was read from its text); the Cairnmouth one is not revealed.
		expect(valdoria.claims.map((c: { id: string }) => c.id)).toEqual([world.c.located]);
		// A claim whose object is GM-only is withheld too.
		const out = await call(viewer(), 'entity_claims', {
			entry: world.e.valdoria,
			direction: 'out'
		});
		expect(out.claims).toEqual([]);

		const gap = await refusal(call(viewer(), 'entity_claims', { entry: world.e.cairn }));
		expect(gap.code).toBe('not_found');
		const hidden = await refusal(call(viewer(), 'entity_claims', { entry: world.e.vault }));
		expect(hidden.code).toBe('not_found');
	});

	it("returns an entry's claims to the GM even when they are about a GM-only entry", async () => {
		const result = await call(gm(), 'entity_claims', { entry: world.e.vault });
		expect(result.claims.map((c: { id: string }) => c.id)).toEqual([
			world.c.vault,
			world.c.vaultAsserted,
			world.c.toVault
		]);
		expect(result.claims[0].evidence.excerpt).toBe('The hidden vault holds the Concord crown.');
	});
});

describe('neighbours', () => {
	it('walks one hop with the claims behind each edge', async () => {
		const result = await call(gm(), 'neighbours', { entry: world.e.aldric });
		expect(result.root.id).toBe(world.e.aldric);
		expect(result.nodes).toEqual([
			{ entry: expect.objectContaining({ id: world.e.watch }), distance: 1 }
		]);
		expect(result.edges).toHaveLength(1);
		expect(result.edges[0]).toMatchObject({
			distance: 1,
			from: { id: world.e.aldric },
			to: { id: world.e.watch },
			predicate: { key: 'member_of' },
			derived: false
		});
		expect(result.edges[0].claims).toEqual([
			{
				id: world.c.member,
				validFrom: null,
				validTo: null,
				evidence: expect.objectContaining({ sourceKind: 'reading' }),
				chain: null
			}
		]);
		expect(result.hasMore).toBe(false);
	});

	it('reaches further with more hops and says how far each entry is', async () => {
		const result = await call(gm(), 'neighbours', { entry: world.e.aldric, hops: 2 });
		const distances = Object.fromEntries(
			result.nodes.map((n: { entry: { name: string }; distance: number }) => [
				n.entry.name,
				n.distance
			])
		);
		// Valdoria is reached through the Watch; the vault and Cairnmouth through Valdoria.
		expect(distances).toEqual({
			'Harbour Watch': 1,
			Valdoria: 2
		});
		const three = await call(gm(), 'neighbours', { entry: world.e.aldric, hops: 3 });
		const names = three.nodes.map((n: { entry: { name: string } }) => n.entry.name).sort();
		expect(names).toEqual(['Cairnmouth', 'Harbour Watch', 'The Hidden Vault', 'Valdoria']);
	});

	it('follows only the predicates asked for', async () => {
		const result = await call(gm(), 'neighbours', {
			entry: world.e.aldric,
			hops: 3,
			predicates: ['member_of']
		});
		expect(result.edges.map((e: { predicate: { key: string } }) => e.predicate.key)).toEqual([
			'member_of'
		]);
	});

	it('says when the cap cut the walk short', async () => {
		const result = await call(gm(), 'neighbours', { entry: world.e.valdoria, hops: 1, limit: 1 });
		expect(result.edges).toHaveLength(1);
		expect(result.hasMore).toBe(true);
	});

	it('walks only discovered claims for a viewer, never through a GM-only entry', async () => {
		const result = await call(viewer(), 'neighbours', { entry: world.e.aldric, hops: 3 });
		const names = result.nodes.map((n: { entry: { name: string } }) => n.entry.name);
		expect(names.sort()).toEqual(['Harbour Watch', 'Valdoria']);
		const toValdoria = result.edges.find(
			(e: { to: { id: string } }) => e.to.id === world.e.valdoria
		);
		expect(toValdoria.claims.map((c: { id: string }) => c.id)).toEqual([world.c.located]);
		expect(JSON.stringify(result)).not.toContain('Hidden Vault');
		expect(JSON.stringify(result)).not.toContain('Cairnmouth');
	});
});

describe('an entry not read yet (LOR-1303)', () => {
	it('is marked in the graph for the GM and never told to a viewer', async () => {
		const [watch] = await db
			.insert(entryReading)
			.values({
				entityId: world.e.watch,
				universeId: world.universeId,
				sentences: [],
				unresolved: [],
				version: 1,
				waiting: true
			})
			.returning();
		const marked = async (ctx: ToolContext) =>
			(await call(ctx, 'neighbours', { entry: world.e.aldric })).nodes
				.filter((node: { notReadYet?: boolean }) => node.notReadYet)
				.map((node: { entry: { id: string } }) => node.entry.id);
		try {
			expect(await marked(gm())).toEqual([world.e.watch]);
			expect(await marked(viewer())).toEqual([]);
		} finally {
			await db.delete(entryReading).where(eq(entryReading.entityId, watch!.entityId));
		}
	});
});

describe('world_at_session', () => {
	const ids = (r: { claims: Array<{ id: string }> }) => r.claims.map((c) => c.id).sort();
	const always = () => [
		world.c.member,
		world.c.located,
		world.c.statement,
		world.c.secret,
		world.c.vault,
		world.c.vaultAsserted,
		world.c.toVault,
		world.c.fromCairnText,
		world.c.unrevealed
	];

	it('returns the claims whose interval holds at the session, with the interval', async () => {
		const at1 = await call(gm(), 'world_at_session', { session: world.e.session3 });
		const at2 = await call(gm(), 'world_at_session', { session: world.e.session4 });
		expect(at1.ordinal).toBe(1);
		expect(at1.session).toMatchObject({ id: world.e.session3, kind: 'session' });
		expect(at2.ordinal).toBe(2);
		// One claim ends at session 1 and one begins at session 2; the rest have no interval and hold at both.
		expect(ids(at1)).toEqual([...always(), world.c.fromVaultText].sort());
		expect(ids(at2)).toEqual([...always(), world.c.ring].sort());
		const ended = at1.claims.find((c: { id: string }) => c.id === world.c.fromVaultText);
		expect(ended).toMatchObject({ validFrom: null, validTo: 1 });
		const begun = at2.claims.find((c: { id: string }) => c.id === world.c.ring);
		expect(begun).toMatchObject({ validFrom: 2, validTo: null });
		// Inactive claims are never part of a world.
		expect(ids(at1)).not.toContain(world.c.retracted);
		expect(at1.claims.every((c: { evidence: unknown }) => c.evidence)).toBe(true);
	});

	it('can be narrowed to the claims about one entry', async () => {
		const result = await call(gm(), 'world_at_session', {
			session: world.e.session3,
			entry: world.e.watch
		});
		// The Watch's value claim begins at session 2, so it is not in the world at session 1.
		expect(ids(result)).toEqual([world.c.member, world.c.located, world.c.fromVaultText].sort());
	});

	it('refuses an entry that is not a session, and a session that does not exist', async () => {
		const notSession = await refusal(call(gm(), 'world_at_session', { session: world.e.valdoria }));
		expect(notSession.code).toBe('invalid_input');
		const missing = await refusal(call(gm(), 'world_at_session', { session: 'nope' }));
		expect(missing.code).toBe('not_found');
	});

	it("is the GM's: a past state of the world is a timeline a viewer has not been told", async () => {
		const err = await refusal(call(viewer(), 'world_at_session', { session: world.e.session3 }));
		expect(err.code).toBe('forbidden');
	});
});

describe('time for a non-GM', () => {
	it("leaves out a claim that has ended at the table's current session, and never tells an interval", async () => {
		// Its own world: its second session is revealed, so the table is at session 2.
		const other = await seedWorld(db);
		await revealEntityLive(db, { universeId: other.universeId, entityId: other.e.session4 });
		await db.update(claim).set({ validTo: 1 }).where(eq(claim.id, other.c.located));
		await db
			.update(claim)
			.set({ validFrom: 1, validLabel: 'the third winter' })
			.where(eq(claim.id, other.c.member));
		// The players read the interval as it was revealed, so the Watch is revealed again.
		await revealChosen(db, {
			universeId: other.universeId,
			entityId: other.e.watch,
			sessionEntityId: null,
			...newText((await revealOffer(db, other.universeId, other.e.watch))!),
			claimIds: [],
			update: true
		});

		const forViewer = await call(contextFor(other, 'viewer'), 'entity_claims', {
			entry: other.e.watch
		});
		// The Watch is located in Valdoria only until session 1: at session 2 the players are not shown it.
		expect(forViewer.claims.map((c: { id: string }) => c.id)).toEqual([other.c.member]);
		expect(forViewer.claims[0]).toMatchObject({ validFrom: null, validTo: null, validLabel: null });
		expect(JSON.stringify(forViewer)).not.toContain('third winter');

		const forGm = await call(contextFor(other, 'owner'), 'entity_claims', { entry: other.e.watch });
		const located = forGm.claims.find((c: { id: string }) => c.id === other.c.located);
		expect(located).toMatchObject({ validTo: 1 });
		const member = forGm.claims.find((c: { id: string }) => c.id === other.c.member);
		expect(member).toMatchObject({ validFrom: 1, validLabel: 'the third winter' });
	});
});

describe('open_flags', () => {
	it("lists the pending audit flag with both sentences, their entries and spans, and says it is the model audit's", async () => {
		const result = await call(gm(), 'open_flags', {});
		expect(result.flags).toHaveLength(1);
		const [flag] = result.flags;
		expect(flag.id).toBe(world.proposals.flag);
		expect(flag).toMatchObject({ source: 'model_audit', rule: null });
		expect(flag.reason).toContain('may disagree');
		expect(flag.statements).toEqual([
			{
				entry: expect.objectContaining({ id: world.e.aldric, name: 'Aldric Vane' }),
				statement: 'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.',
				span: { start: 0, end: 72 },
				claim: null,
				saidBy: null
			},
			{
				entry: expect.objectContaining({ id: world.e.watch }),
				statement: 'The Harbour Watch keeps the quays of Valdoria.',
				span: { start: 0, end: 46 },
				claim: null,
				saidBy: null
			}
		]);
	});

	it('filters by entry', async () => {
		const some = await call(gm(), 'open_flags', { entry: world.e.watch });
		expect(some.flags).toHaveLength(1);
		const none = await call(gm(), 'open_flags', { entry: world.e.valdoria });
		expect(none.flags).toEqual([]);
	});

	it("is the GM's: a viewer is refused", async () => {
		const err = await refusal(call(viewer(), 'open_flags', {}));
		expect(err.code).toBe('forbidden');
	});
});

describe('pending_proposals', () => {
	it('lists what awaits a decision with its evidence, and neither flags nor decided ones', async () => {
		const result = await call(gm(), 'pending_proposals', {});
		const ids = result.proposals.map((p: { id: string }) => p.id).sort();
		expect(ids).toEqual([world.proposals.update, world.proposals.relation].sort());

		const relation = result.proposals.find(
			(p: { id: string }) => p.id === world.proposals.relation
		);
		expect(relation).toMatchObject({
			kind: 'relation',
			trigger: 'save',
			target: { id: world.e.watch },
			related: { id: world.e.aldric },
			predicateKey: 'member_of'
		});
		expect(relation.evidence).toEqual([
			{
				kind: 'mention',
				quote: 'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.',
				detail: 'Harbour Watch'
			},
			{ kind: 'relation', quote: null, detail: 'Aldric Vane > Harbour Watch' }
		]);
		const update = result.proposals.find((p: { id: string }) => p.id === world.proposals.update);
		expect(update.evidence).toEqual([
			{ kind: 'instruction', quote: 'Say when Aldric was dismissed.', detail: null }
		]);
	});

	it('filters by kind and by entry', async () => {
		const updates = await call(gm(), 'pending_proposals', { kind: 'update' });
		expect(updates.proposals.map((p: { id: string }) => p.id)).toEqual([world.proposals.update]);
		const aboutWatch = await call(gm(), 'pending_proposals', { entry: world.e.watch });
		expect(aboutWatch.proposals.map((p: { id: string }) => p.id)).toEqual([
			world.proposals.relation
		]);
	});

	it('keeps a recorded session from an assistant over MCP (LOR-1263)', async () => {
		const other = await seedWorld(db);
		await db
			.update(proposal)
			.set({ origin: 'session' })
			.where(eq(proposal.id, other.proposals.update));
		const ids = async (origin: 'loremaster' | 'mcp:test') => {
			const result = await call(contextFor(other, 'owner', { origin }), 'pending_proposals', {});
			return result.proposals.map((p: { id: string }) => p.id);
		};
		expect(await ids('loremaster')).toContain(other.proposals.update);
		expect(await ids('mcp:test')).toEqual([other.proposals.relation]);
	});

	it("is the GM's: a viewer is refused", async () => {
		const err = await refusal(call(viewer(), 'pending_proposals', {}));
		expect(err.code).toBe('forbidden');
	});
});

describe('who may ask', () => {
	it('treats owner and editor as the GM and a viewer as the table', async () => {
		const asRoles: Caller['role'][] = ['owner', 'editor', 'viewer'];
		const seen: Record<string, number> = {};
		for (const role of asRoles) {
			const result = await call(contextFor(world, role), 'list_entries', {});
			seen[role] = result.entries.length;
		}
		expect(seen).toEqual({ owner: 8, editor: 8, viewer: 5 });
	});
});

describe('what a player is told an undiscovered entry is called', () => {
	it('is the name they have read, on every tool that names it (LOR-1583)', async () => {
		const other = await seedWorld(db);
		const make = async (name: string, body: string) => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: other.universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.place,
					name,
					slug: unique('e'),
					body
				})
				.returning();
			return row!.id;
		};
		const cellar = await make('The Salt Cellar', 'Below.');
		const stair = await make('The Stair', 'The stair goes down to [[The Salt Cellar]].');
		await revealEntityLive(db, { universeId: other.universeId, entityId: stair });
		await db.update(entity).set({ name: 'The Smuggling Vault' }).where(eq(entity.id, cellar));
		const player = () => contextFor(other, 'viewer');

		expect(await call(player(), 'get_entry', { entry: cellar })).toMatchObject({
			status: 'gap',
			entry: { name: 'The Salt Cellar' }
		});
		const listed = await call(player(), 'list_entries', { nameContains: 'cellar' });
		expect(listed.entries.map((e: { name: string }) => e.name)).toEqual(['The Salt Cellar']);
		const probed = await call(player(), 'list_entries', { nameContains: 'smuggling' });
		expect(probed.entries).toEqual([]);
	});
});
