/**
 * LOR-2258, against the real handlers and a real Postgres: a new entry's card holds its links,
 * a rejection is taken back with what fell with it, the GM's rewrite is accepted as theirs and
 * no import writes over it, and no refusal speaks English or names an id.
 */
import { randomUUID } from 'node:crypto';
import {
	addStatements,
	closeDb,
	createDb,
	eq,
	foldEntitySightingIntoPendingProposal,
	readEntityCreatePatch,
	rewriteAdditions,
	sql,
	type Db
} from '@canonry/db';
import {
	entity,
	proposal,
	proposalPlan,
	relationType,
	revision,
	universe,
	universeMember,
	user,
	SHIPPED_ENTITY_KIND_ID
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import type { DecisionCardData } from '#lib/server/decision-card.ts';
import { decisionQueue } from '#lib/server/decision-queue.ts';
import { testDatabaseUrl } from '../../../../../test-database-url.js';
import { GET, POST } from './+server.js';

process.env.DATABASE_URL ??= testDatabaseUrl();

describe('the queue card (LOR-2258)', () => {
	let db: Db;
	let universeId: string;
	let slug: string;
	let planId: string;
	let relationTypeId: string;
	const ownerId = `desk-${randomUUID()}`;

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 2 });
		await db.insert(user).values({ id: ownerId, name: 'gm', email: `${ownerId}@example.test` });
		slug = `desk-${randomUUID()}`;
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: ownerId, name: 'Desk', slug, kind: 'homebrew' })
			.returning();
		universeId = world!.id;
		await db.insert(universeMember).values({ universeId, userId: ownerId, role: 'owner' });
		const [plan] = await db
			.insert(proposalPlan)
			.values({ universeId, trigger: 'import', summary: 's', status: 'ready' })
			.returning();
		planId = plan!.id;
		const [type] = await db
			.insert(relationType)
			.values({
				universeId,
				key: 'sworn_to',
				label: 'sworn to',
				inverseLabel: 'holds the oath of',
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['faction']
			})
			.returning();
		relationTypeId = type!.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, ownerId));
		await closeDb(db);
	});

	async function newEntry(name: string, type = 'character'): Promise<string> {
		const [row] = await db
			.insert(proposal)
			.values({
				universeId,
				planId,
				trigger: 'import',
				kind: 'create',
				patch: { type, name, slug: `${name}-${randomUUID()}`, aliases: [], body: 'Drafted.' },
				rationale: 'r',
				evidence: {}
			})
			.returning();
		return row!.id;
	}

	async function linkBetween(from: string, to: string): Promise<string> {
		const [row] = await db
			.insert(proposal)
			.values({
				universeId,
				planId,
				trigger: 'import',
				kind: 'relation',
				targetEntityProposalId: from,
				relatedEntityProposalId: to,
				relationTypeId,
				patch: {},
				rationale: 'r',
				evidence: {}
			})
			.returning();
		return row!.id;
	}

	const locals = () => ({ user: { id: ownerId }, locale: 'it' }) as unknown as App.Locals;

	const post = async (id: string, body: object) =>
		(await (
			await POST({
				params: { universe: slug, proposal: id },
				locals: locals(),
				request: new Request('http://localhost/review', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(body)
				})
			} as Parameters<typeof POST>[0])
		).json()) as Record<string, unknown>;

	const card = async (id: string) =>
		(await (
			await GET({
				params: { universe: slug, proposal: id },
				locals: locals(),
				request: new Request('http://localhost/review', {
					headers: { accept: 'application/json' }
				})
			} as Parameters<typeof GET>[0])
		).json()) as Extract<DecisionCardData, { type: 'change' }>;

	const outcomeOf = async (id: string) =>
		(await db.select().from(proposal).where(eq(proposal.id, id)))[0]!.outcome;

	it('puts a link on the card of the entry it names, and off the list until then', async () => {
		const mira = await newEntry('Mira');
		const ledger = await newEntry('Ledger', 'faction');
		const link = await linkBetween(mira, ledger);

		expect((await card(mira)).links).toMatchObject([
			{ id: link, from: 'Mira', to: 'Ledger', waitingFor: 'Ledger' }
		]);
		const queue = await decisionQueue(db, universeId);
		expect(queue.items.find((item) => item.id === link)?.within?.sort()).toEqual(
			[mira, ledger].sort()
		);
		expect(queue.items.find((item) => item.id === mira)?.links).toBe(1);

		// The other end is made: the link can now be added with this entry.
		await post(ledger, { action: 'accept', version: 0 });
		expect((await card(mira)).links).toMatchObject([{ id: link, waitingFor: null }]);
	});

	it('takes a rejection back, with the link that fell with it', async () => {
		const vane = await newEntry('Vane');
		const house = await newEntry('House', 'faction');
		const link = await linkBetween(vane, house);

		expect(await post(vane, { action: 'reject' })).toMatchObject({ dropped: [link] });
		expect(await outcomeOf(link)).toBe('superseded');
		await post(vane, { action: 'undo', undoing: 'rejected' });

		expect(await outcomeOf(vane)).toBe('pending');
		expect(await outcomeOf(link)).toBe('pending');
	});

	it('leaves a link down while its other end stays rejected', async () => {
		const a = await newEntry('Ash');
		const b = await newEntry('Bell', 'faction');
		const link = await linkBetween(a, b);
		await post(a, { action: 'reject' });
		await post(b, { action: 'reject' });

		await post(a, { action: 'undo', undoing: 'rejected' });

		expect(await outcomeOf(link)).toBe('superseded');
	});

	it('takes back the names an import’s card gave up when its rejection is undone', async () => {
		const harbor = await newEntry('Harbor');
		await db.update(proposal).set({ trigger: 'import' }).where(eq(proposal.id, harbor));
		const dock = await newEntry('Dock', 'place');
		await db
			.update(proposal)
			.set({ evidence: { leftOffAliases: [{ alias: 'Harbor', name: 'Harbor' }] } })
			.where(eq(proposal.id, dock));
		const aliases = async () => {
			const [row] = await db.select().from(proposal).where(eq(proposal.id, dock));
			return readEntityCreatePatch(row!.patch).aliases.map((alias) => alias.text);
		};

		await post(harbor, { action: 'reject' });
		expect(await aliases()).toEqual(['Harbor']);
		await post(harbor, { action: 'undo', undoing: 'rejected' });

		expect(await aliases()).toEqual([]);
	});

	it('accepts what the GM wrote as theirs, and no import writes over it', async () => {
		const id = await newEntry('Orla');

		const edited = (await post(id, {
			action: 'edit',
			name: 'Orla Vey',
			body: 'She keeps the ferry.'
		})) as unknown as Extract<DecisionCardData, { type: 'change' }>;
		expect(edited.candidate).toMatchObject({ targetName: 'Orla Vey', edited: true });
		await foldEntitySightingIntoPendingProposal(db, {
			proposalId: id,
			documentId: randomUUID(),
			sourceRef: { path: 'notes/ferry.md' },
			contentHash: 'h',
			names: ['The Ferrywoman'],
			note: 'Something the importer read later.'
		} as Parameters<typeof foldEntitySightingIntoPendingProposal>[1]);
		const [waiting] = await db.select().from(proposal).where(eq(proposal.id, id));
		expect(readEntityCreatePatch(waiting!.patch).body).toBe('She keeps the ferry.');

		// The card shown before the edit is not the one an accept writes.
		expect(await post(id, { action: 'accept', version: 0 })).toMatchObject({ cardChanged: true });
		await post(id, { action: 'accept', version: edited.candidate.version });

		const [decided] = await db.select().from(proposal).where(eq(proposal.id, id));
		const [written] = await db
			.select()
			.from(revision)
			.where(eq(revision.id, decided!.appliedRevisionId!));
		expect(written).toMatchObject({
			authorKind: 'human',
			authorUserId: ownerId,
			name: 'Orla Vey',
			body: 'She keeps the ferry.'
		});
	});

	it('leaves a card the Loremaster wrote when an edit changes nothing', async () => {
		const id = await newEntry('Quill');

		const same = (await post(id, {
			action: 'edit',
			name: 'Quill',
			body: 'Drafted.'
		})) as unknown as Extract<DecisionCardData, { type: 'change' }>;

		expect(same.candidate.edited).toBe(false);
	});

	it('refuses in the reader’s words, with no id in them', async () => {
		const mira = await newEntry('Nil');
		const other = await newEntry('Oak', 'faction');
		const link = await linkBetween(mira, other);
		await post(mira, { action: 'reject' });

		await expect(post(link, { action: 'accept', version: 0 })).rejects.toSatisfy(
			(err) =>
				isHttpError(err, 409) && err.body.message === messages('it').proposals.errors.alreadyDecided
		);
	});

	const stored = async (id: string) =>
		(await db.select().from(proposal).where(eq(proposal.id, id)))[0]!;

	it('never accepts unseen text on a card whose evidence is a list', async () => {
		const id = await newEntry('Lark');
		await db.update(proposal).set({ evidence: [] }).where(eq(proposal.id, id));

		await post(id, { action: 'edit', version: 0, body: 'Rewritten elsewhere.' });

		expect(await post(id, { action: 'accept', version: 0 })).toMatchObject({ cardChanged: true });
	});

	it('does not write an edit over a card newer than the one it started from', async () => {
		const id = await newEntry('Moss');
		await post(id, { action: 'edit', version: 0, body: 'First tab.' });

		expect(await post(id, { action: 'edit', version: 0, body: 'Second tab.' })).toMatchObject({
			cardChanged: true
		});
		expect(readEntityCreatePatch((await stored(id)).patch).body).toBe('First tab.');
	});

	it('keeps a card the Loremaster wrote his when only the name changes', async () => {
		const id = await newEntry('Reed');

		await post(id, { action: 'edit', version: 0, name: 'Reed Vale', body: 'Drafted.' });

		expect((await stored(id)).authorKind).toBe('ai_accepted');
	});

	it('counts an undo of something already waiting as done', async () => {
		const id = await newEntry('Sage');

		expect(await post(id, { action: 'undo', undoing: 'rejected' })).toMatchObject({
			outcome: 'pending'
		});
	});

	it('writes nothing other pages add into a card the GM renamed or rewrote', async () => {
		const id = await newEntry('Tarn');
		await post(id, { action: 'edit', version: 0, body: 'His own words.' });

		await addStatements(db, {
			universeId,
			importJobId: randomUUID(),
			target: { card: id },
			addition: { path: 'b.md', text: 'Added by a page.', sentences: ['Added by a page.'] },
			evidence: {},
			rationale: 'r',
			modelId: 'm',
			locale: 'it'
		} as unknown as Parameters<typeof addStatements>[1]);

		const row = await stored(id);
		expect(readEntityCreatePatch(row.patch).body).toBe('His own words.');
		expect((row.evidence as { sourceSkipped?: boolean }).sourceSkipped).toBe(true);
	});

	it('takes no page\u2019s addition back out of, or into, a card the GM rewrote', async () => {
		const id = await newEntry('Urn');
		const addition = { path: 'c.md', text: 'Old addition.', sentences: ['Old addition.'] };
		await db
			.update(proposal)
			.set({ trigger: 'import', evidence: { additions: [addition] } })
			.where(eq(proposal.id, id));
		await post(id, { action: 'edit', version: 0, body: 'Old addition. His own words.' });

		await rewriteAdditions(db, universeId, () => null);

		const row = await stored(id);
		expect(readEntityCreatePatch(row.patch).body).toBe('Old addition. His own words.');
		expect((row.evidence as { sourceSkipped?: boolean }).sourceSkipped).toBe(true);
	});

	it('settles a marked sentence on a card the GM edited', async () => {
		const id = await newEntry('Vale');
		await db
			.update(proposal)
			.set({
				patch: sql`${proposal.patch} || ${JSON.stringify({ plot: ['She is the heir.'] })}::jsonb`
			})
			.where(eq(proposal.id, id));
		const edited = (await post(id, {
			action: 'edit',
			version: 0,
			body: 'She is the heir. She waits.'
		})) as unknown as Extract<DecisionCardData, { type: 'change' }>;

		expect(
			await post(id, { action: 'showPlot', version: edited.candidate.version })
		).toHaveProperty('diff');
	});

	it('does not offer joining into a card the GM edited', async () => {
		const other = await newEntry('Wren');
		const target = await newEntry('Wren the Elder');
		await db
			.update(proposal)
			.set({ evidence: { ambiguousCandidateIds: [target] } })
			.where(eq(proposal.id, other));
		expect((await card(other)).candidate).toMatchObject({ sameAs: [{ id: target }] });

		await post(target, { action: 'edit', version: 0, body: 'His own.' });

		expect((await card(other)).candidate).toMatchObject({ sameAs: [] });
	});

	it('brings a link its new type\u2019s inverse, kinds and traits, its reason and its source', async () => {
		const a = await newEntry('Ula');
		const b = await newEntry('Vat', 'faction');
		await db.insert(proposal).values({
			universeId,
			planId,
			trigger: 'import',
			kind: 'relation_type_new',
			patch: {
				kind: 'relation_type_new',
				label: 'guards',
				inverseLabel: 'guarded by',
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['faction'],
				temporal: true,
				relations: [
					{ fromProposalId: a, toProposalId: b, rationale: 'The page says so.', evidence: {} }
				]
			},
			rationale: 'r',
			evidence: {}
		});

		expect((await card(a)).links?.[0]).toMatchObject({
			inverse: 'guarded by',
			kinds: { from: ['character'], to: ['faction'] },
			traits: ['temporal'],
			rationale: 'The page says so.',
			isFrom: true,
			otherKind: 'faction'
		});
	});

	/** An entry with two sentences, and a drafted update of it per body in `after`. */
	async function changesOf(name: string, ...after: string[]) {
		const before = 'She keeps the ferry. It is old.';
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name,
				slug: `${name}-${randomUUID()}`,
				body: before
			})
			.returning();
		const ids: string[] = [];
		for (const [at, text] of after.entries()) {
			const [draft] = await db
				.insert(proposal)
				.values({
					universeId,
					planId,
					trigger: 'import',
					kind: 'update',
					targetEntityId: row!.id,
					patch: { before, after: text },
					rationale: 'r',
					evidence: { sourceRef: { path: `notes/${name}-${at}.md` } },
					createdAt: new Date(Date.now() + at)
				})
				.returning();
			ids.push(draft!.id);
		}
		const body = async () =>
			(await db.select().from(entity).where(eq(entity.id, row!.id)))[0]!.body;
		return { ids, body, before };
	}

	it('puts every change of one entry on one card, and takes them in any order', async () => {
		const ferry = 'She keeps the ferry. It is old.';
		const { ids, body } = await changesOf(
			'Brina',
			`${ferry}\n\nShe sings.`,
			`${ferry}\n\nShe has a dog.`,
			ferry.replace('It is old', 'It is new'),
			ferry.replace('It is old', 'It leaks')
		);
		const [sings, dog, renewed, leaks] = ids as [string, string, string, string];

		const queue = await decisionQueue(db, universeId);
		expect(queue.items.find((item) => item.id === sings)?.changes).toBe(4);
		for (const id of [dog, renewed, leaks]) {
			expect(queue.items.find((item) => item.id === id)?.within).toEqual([sings]);
		}
		const shown = await card(dog);
		expect(shown.changes?.map((one) => one.candidate.id)).toEqual(ids);
		// The two rewrites of one sentence cannot both go.
		expect(shown.changes?.map((one) => one.clashes)).toEqual([[], [], [], [renewed]]);
		expect(shown.changes?.[0]!.candidate.evidenceViews[0]!.reason).toMatchObject({
			path: 'Brina-0.md'
		});

		for (const id of [renewed, dog, sings]) {
			expect(await post(id, { action: 'accept', version: 0 })).toMatchObject({
				outcome: 'accepted'
			});
		}
		expect(await body()).toBe('She keeps the ferry. It is new.\n\nShe has a dog.\n\nShe sings.');

		// Only the clash is left, alone, and it says what the entry reads now.
		const last = await card(leaks);
		expect(last.changes).toBeUndefined();
		expect(last.candidate.currentText).toBe(await body());
	});

	it('takes the link type that fell with a rejected entry off the queue with it', async () => {
		const ada = await newEntry('Ada');
		const bo = await newEntry('Bo', 'faction');
		const [type] = await db
			.insert(proposal)
			.values({
				universeId,
				planId,
				trigger: 'import',
				kind: 'relation_type_new',
				patch: {
					kind: 'relation_type_new',
					label: 'owes',
					relations: [{ fromProposalId: ada, toProposalId: bo, rationale: 'r', evidence: {} }]
				},
				rationale: 'r',
				evidence: {}
			})
			.returning();

		expect(await post(bo, { action: 'reject' })).toMatchObject({ dropped: [type!.id] });
	});
});
