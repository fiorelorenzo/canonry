/**
 * LOR-1689: accepting a drafted update never writes over what the entry gained since it was
 * drafted, whatever wrote the draft. The draft's change goes in where every passage it touches is
 * still word for word the same, and the accept is refused everywhere else; an undo refuses once
 * the entry has been edited after the accept.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	closeDb,
	createProposalPlan,
	eq,
	ProposalStaleError,
	rebaseBody,
	recordProposalDiff,
	UndoNotPossibleError,
	undoAcceptedProposal,
	type Db
} from '../src/index.js';
import {
	entity,
	proposalTriggerEnum,
	revision,
	SHIPPED_ENTITY_KIND_ID
} from '../src/schema/index.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

const BEFORE =
	'Aldric leads the watch.\n\nThe watch is forty strong.\n\nHe drinks at the Gilded Rat.';
/** The draft rewrites the first paragraph. */
const AFTER = BEFORE.replace('leads the watch', 'was discharged');

describe('rebaseBody', () => {
	it('applies the draft where the text around its change is as it was', () => {
		expect(rebaseBody(BEFORE, AFTER, BEFORE)).toBe(AFTER);
		expect(rebaseBody(BEFORE, AFTER, BEFORE.replace('the Gilded Rat', 'home'))).toBe(
			AFTER.replace('the Gilded Rat', 'home')
		);
		// The paragraph next to the change is its context: blank lines are not.
		expect(rebaseBody(BEFORE, AFTER, BEFORE.replace('forty', 'fifty'))).toBeNull();
	});

	it('never lands a change under another heading', () => {
		const two = '## Aldric\n\nStatus: alive.\n\n## Corvin\n\nStatus: alive.';
		const dead = two.replace('alive', 'dead');
		const swapped = '## Corvin\n\nStatus: alive.\n\n## Aldric\n\nStatus: alive.';
		expect(rebaseBody(two, dead, swapped)).toBeNull();
		expect(rebaseBody(two, dead, two.replace('## Aldric', '## Aldric the Grey'))).toBeNull();
		// A section added after the one the draft appends to would take the sentence with it.
		const one = '## Aldric\n\nHe sails.';
		expect(rebaseBody(one, `${one}\n\nHe is gone.`, `${one}\n\n## Corvin\n\nHe stays.`)).toBeNull();
	});

	it('refuses a place that identical lines make ambiguous', () => {
		const list = 'Aldric\n\nStatus: alive.\n\nCorvin\n\nStatus: alive.';
		const swapped = 'Corvin\n\nStatus: alive.\n\nAldric\n\nStatus: alive.';
		expect(rebaseBody(list, list.replace('alive', 'dead'), swapped)).toBeNull();
		const same = 'x\n\nStatus: alive.\n\nx\n\nStatus: alive.\n\nx';
		expect(rebaseBody(same, same.replace('alive', 'dead'), `${same}\n\nMore.`)).toBeNull();
	});

	it('reads an entry stored with Windows line ends as the same text', () => {
		expect(rebaseBody(BEFORE, AFTER, BEFORE.replaceAll('\n', '\r\n'))).toBe(AFTER);
	});

	it('refuses a passage that is no longer word for word the same', () => {
		expect(rebaseBody(BEFORE, AFTER, BEFORE.replace('leads', 'led'))).toBeNull();
		expect(rebaseBody(BEFORE, AFTER, 'Something else entirely.')).toBeNull();
		expect(rebaseBody('', 'A first line.', 'The GM wrote first.')).toBeNull();
	});

	it('keeps both of two additions in the same place, the later draft after', () => {
		const note = (body: string, text: string) => `${body}\n\n${text}`;
		expect(rebaseBody(BEFORE, note(BEFORE, 'Second note.'), note(BEFORE, 'First note.'))).toBe(
			note(note(BEFORE, 'First note.'), 'Second note.')
		);
		expect(rebaseBody(BEFORE, note(BEFORE, 'Same note.'), note(BEFORE, 'Same note.'))).toBe(
			note(BEFORE, 'Same note.')
		);
	});

	it('never moves a change into or out of a secret block', () => {
		const open = 'One.\n\nTwo.\n\nThree.';
		const draft = 'One.\n\nTwo, and the key is under it.\n\nThree.';
		// Hidden since, with the passage untouched inside it: the change stays hidden.
		const hidden = `:::secret\n\n${open}\n\n:::`;
		expect(rebaseBody(open, draft, hidden)).toBeNull();
		// Drafted inside a secret block that has since been opened: refused.
		expect(rebaseBody(hidden, hidden.replace('Two.', 'Two, and the key.'), open)).toBeNull();
		const inside = 'Before.\n\n:::secret\n\nOne.\n\nTwo.\n\nThree.\n\n:::';
		expect(
			rebaseBody(
				inside,
				inside.replace('Two.', 'Two changed.'),
				inside.replace('Before.', 'Before, edited.')
			)
		).toBe(inside.replace('Two.', 'Two changed.').replace('Before.', 'Before, edited.'));
		// An addition lands after a block the GM appended and left open: refused, not hidden.
		expect(rebaseBody(open, `${open}\n\nFour.`, `${open}\n\n:::secret\nA secret.`)).toBeNull();
		// The text has just been hidden: a sentence appended to it must not land in the open.
		const about = 'He is kind.\n\nHe sails.';
		const appended = `${about}\n\nHe killed Bo at sea.`;
		expect(rebaseBody(about, appended, `:::secret\n\n${about}\n\n:::`)).toBeNull();
		expect(rebaseBody(about, appended, 'He is kind.\n\n:::secret\n\nHe sails.\n\n:::')).toBeNull();
		// A secret block added after the text hides nothing of what the draft appends to.
		const after = `${about}\n\n:::secret\n\nA secret.\n\n:::`;
		expect(rebaseBody(about, appended, after)).toBe(`${after}\n\nHe killed Bo at sea.`);
	});
});

describe('accepting a drafted update over a later save', () => {
	let db: Db;
	let universeId: string;

	beforeAll(async () => {
		db = testDb();
		universeId = (await insertHomebrewUniverse(db)).id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function entry(body = BEFORE) {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric',
				slug: unique('aldric'),
				body
			})
			.returning();
		await save(row!.id, body);
		return row!.id;
	}

	/** A save of the entry, as the editor records one. */
	async function save(entityId: string, body: string, name = 'Aldric') {
		await db
			.update(entity)
			.set({ body, name, updatedAt: new Date() })
			.where(eq(entity.id, entityId));
		await db
			.insert(revision)
			.values({ universeId, entityId, authorKind: 'human', name, aliases: [], body });
	}

	const bodyOf = async (entityId: string) =>
		(await db.select().from(entity).where(eq(entity.id, entityId)))[0]!;

	async function draft(
		entityId: string,
		patch: Record<string, unknown>,
		trigger: (typeof proposalTriggerEnum.enumValues)[number] = 'save'
	) {
		const { proposals } = await createProposalPlan(db, {
			universeId,
			trigger,
			summary: 's',
			candidateCap: 1,
			estimatedCredits: 0,
			candidates: [
				{ kind: 'update', targetEntityId: entityId, rationale: 'r', evidence: [], rank: 0 }
			]
		});
		await recordProposalDiff(db, {
			proposalId: proposals[0]!.id,
			patch,
			provider: 'test',
			modelId: 'test',
			credits: 0
		});
		return proposals[0]!.id;
	}

	const accept = (proposalId: string) => acceptProposal(db, { proposalId });
	const undo = (proposalId: string) => undoAcceptedProposal(db, { universeId, proposalId });

	it.each(proposalTriggerEnum.enumValues)(
		'%s: refuses over a changed passage, applies beside a change elsewhere',
		async (trigger) => {
			const moved = await entry();
			const overIt = await draft(moved, { before: BEFORE, after: AFTER }, trigger);
			const later = BEFORE.replace('leads', 'no longer leads');
			await save(moved, later);
			await expect(accept(overIt)).rejects.toMatchObject({
				name: 'ProposalStaleError',
				currentText: later
			});
			expect((await bodyOf(moved)).body).toBe(later);

			const beside = await entry();
			const fits = await draft(beside, { before: BEFORE, after: AFTER }, trigger);
			await save(beside, BEFORE.replace('the Gilded Rat', 'home'));
			await accept(fits);
			expect((await bodyOf(beside)).body).toBe(AFTER.replace('the Gilded Rat', 'home'));
		}
	);

	it('takes two drafts of one entry one after the other only where they do not collide', async () => {
		const id = await entry();
		const first = await draft(id, { before: BEFORE, after: AFTER });
		const elsewhere = await draft(id, {
			before: BEFORE,
			after: BEFORE.replace('the Gilded Rat', 'home')
		});
		const same = await draft(id, { before: BEFORE, after: BEFORE.replace('leads', 'quit') });

		await accept(first);
		await accept(elsewhere);
		await expect(accept(same)).rejects.toBeInstanceOf(ProposalStaleError);
		expect((await bodyOf(id)).body).toBe(AFTER.replace('the Gilded Rat', 'home'));
	});

	it('judges a draft that recorded no text by the revision it was made over', async () => {
		const untouched = await entry();
		const fits = await draft(untouched, { after: AFTER }, 'import');
		await accept(fits);
		expect((await bodyOf(untouched)).body).toBe(AFTER);

		const moved = await entry();
		const overIt = await draft(moved, { after: AFTER }, 'import');
		await save(moved, BEFORE.replace('leads', 'led'));
		await expect(accept(overIt)).rejects.toBeInstanceOf(ProposalStaleError);
	});

	it('leaves a later rename alone, and refuses a draft that renames a renamed entry', async () => {
		const id = await entry();
		const keeps = await draft(
			id,
			{ before: BEFORE, beforeName: 'Aldric', name: 'Aldric', after: AFTER },
			'import'
		);
		await save(id, BEFORE, 'Aldric Vane');
		await accept(keeps);
		expect(await bodyOf(id)).toMatchObject({ name: 'Aldric Vane', body: AFTER });

		const other = await entry();
		const renames = await draft(
			other,
			{ before: BEFORE, beforeName: 'Aldric', name: 'Aldric the Grey' },
			'import'
		);
		await save(other, BEFORE, 'Aldric Vane');
		await expect(accept(renames)).rejects.toBeInstanceOf(ProposalStaleError);
	});

	it('keeps the aliases added since, and leaves out the ones the draft drops', async () => {
		const id = await entry();
		const setAliases = (texts: string[]) =>
			db
				.update(entity)
				.set({ aliases: texts.map((text) => ({ text, language: null })) })
				.where(eq(entity.id, id));
		await setAliases(['Al', 'The Captain']);
		const proposalId = await draft(
			id,
			{
				before: BEFORE,
				beforeName: 'Aldric',
				beforeAliases: ['Al', 'The Captain'],
				name: 'Aldric',
				aliases: ['Al', 'Old Vane']
			},
			'import'
		);
		await setAliases(['Al', 'The Captain', 'Vane']);
		await accept(proposalId);
		expect((await bodyOf(id)).aliases.map((a) => a.text).sort()).toEqual([
			'Al',
			'Old Vane',
			'Vane'
		]);
	});

	it('undoes a rebased accept back to the later save, and not over an edit made after it', async () => {
		const id = await entry();
		const proposalId = await draft(id, { before: BEFORE, after: AFTER });
		const saved = BEFORE.replace('the Gilded Rat', 'home');
		await save(id, saved);

		await accept(proposalId);
		await undo(proposalId);
		expect((await bodyOf(id)).body).toBe(saved);

		await accept(proposalId);
		const edited = 'Aldric was discharged.\n\nHe drinks alone.';
		await save(id, edited);
		await expect(undo(proposalId)).rejects.toMatchObject({
			name: 'UndoNotPossibleError',
			reason: 'changedSince'
		});
		expect((await bodyOf(id)).body).toBe(edited);
	});

	it('does not delete a created entry that has been written in since', async () => {
		const { proposals } = await createProposalPlan(db, {
			universeId,
			trigger: 'save',
			summary: 's',
			candidateCap: 1,
			estimatedCredits: 0,
			candidates: [{ kind: 'create', targetEntityId: null, rationale: 'r', evidence: [], rank: 0 }]
		});
		const slug = unique('wrenn');
		await recordProposalDiff(db, {
			proposalId: proposals[0]!.id,
			patch: { type: 'character', name: 'Wrenn', slug, aliases: [], body: 'Drafted.' },
			provider: 'test',
			modelId: 'test',
			credits: 0
		});
		await accept(proposals[0]!.id);
		const [created] = await db.select().from(entity).where(eq(entity.slug, slug));
		await save(created!.id, 'Drafted, then written in.', 'Wrenn');

		await expect(undo(proposals[0]!.id)).rejects.toBeInstanceOf(UndoNotPossibleError);
		expect((await bodyOf(created!.id)).body).toBe('Drafted, then written in.');
	});
});
