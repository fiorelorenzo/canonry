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
import { splitSecretBlocks } from '@canonry/lang';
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
		// The sentence next to the one rewritten may have changed too: only that one is asked about.
		expect(rebaseBody(BEFORE, AFTER, BEFORE.replace('forty', 'fifty'))).toBe(
			AFTER.replace('forty', 'fifty')
		);
	});

	it('never lands a change under another heading', () => {
		const two = '## Aldric\n\nStatus: alive.\n\n## Corvin\n\nStatus: alive.';
		const dead = two.replace('alive', 'dead');
		const swapped = '## Corvin\n\nStatus: alive.\n\n## Aldric\n\nStatus: alive.';
		expect(rebaseBody(two, dead, swapped)).toBeNull();
		expect(rebaseBody(two, dead, two.replace('## Aldric', '## Aldric the Grey'))).toBeNull();
		// A section added after the one the draft appends to does not take the sentence with it.
		const one = '## Aldric\n\nHe sails.';
		expect(rebaseBody(one, `${one}\n\nHe is gone.`, `${one}\n\n## Corvin\n\nHe stays.`)).toBe(
			`${one}\n\nHe is gone.\n\n## Corvin\n\nHe stays.`
		);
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
	});

	it('adds to a text that was empty when drafted, whatever it says by now', () => {
		expect(rebaseBody('', 'A first line.', 'The GM wrote first.')).toBe(
			'The GM wrote first.\n\nA first line.'
		);
	});

	it('takes two rewrites of two sentences of one paragraph', () => {
		const one = 'Aldric leads the watch. It is forty strong. He drinks.';
		const first = one.replace('leads the watch', 'was discharged');
		const second = one.replace('forty', 'fifty');
		expect(rebaseBody(one, second, first)).toBe(first.replace('forty', 'fifty'));
		expect(rebaseBody(one, one.replace('leads', 'quit'), first)).toBeNull();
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

describe('an addition stays where it was written', () => {
	const add = (before: string, after: string, current = `${before}\n\nSince added.`) =>
		rebaseBody(before, after, current);

	it.each(['secret', 'gmnote'])('at the start of a %s block, inside it', (kind) => {
		const before = `He is kind.\n\n:::${kind}\nHe sails.\n:::`;
		const inside = before.replace('He sails.', 'He lies. He sails.');
		expect(add(before, inside)).toBe(`${inside}\n\nSince added.`);
		const own = before.replace('He sails.', 'He lies.\n\nHe sails.');
		expect(add(before, own)).toBe(`${own}\n\nSince added.`);
	});

	it('at the start of a paragraph, on its line and under its heading', () => {
		const before = 'He is kind.\n\n## Aldric\n\nHe sails.';
		const after = before.replace('He sails.', 'He lies. He sails.');
		expect(add(before, after)).toBe(`${after}\n\nSince added.`);
		const second = 'He is kind.\n\nHe sails.';
		expect(add(second, second.replace('He sails.', 'He lies. He sails.'))).toBe(
			'He is kind.\n\nHe lies. He sails.\n\nSince added.'
		);
	});

	it('says again what only another section says, and a rule or a line of code again', () => {
		const before = '## Aldric\n\nHe sails.\n\n## Corvin\n\nHe stays.';
		const after = before.replace('He stays.', 'He stays. He sails.');
		expect(add(before, after)).toBe(`${after}\n\nSince added.`);
		const ruled = 'He sails.\n\n---\n\n```\ngo\n```';
		const more = `${ruled}\n\n---\n\n\`\`\`\ngo\n\`\`\``;
		expect(rebaseBody(ruled, more, ruled.replace('He sails.', 'He swims.'))).toBe(
			more.replace('He sails.', 'He swims.')
		);
	});

	it('adds a row to its table', () => {
		const before = '| Who | What |\n|---|---|\n| Ada | rope |';
		const after = `${before}\n| Bo | salt |`;
		expect(add(before, after)).toBe(`${after}\n\nSince added.`);
		const bare = 'Who | What\n--- | ---\nAda | rope';
		expect(add(bare, `${bare}\nBo | salt`)).toBe(`${bare}\nBo | salt\n\nSince added.`);
	});
});

/** A small seeded generator, so a failure names the case that reproduces it. */
function random(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

type Block =
	| { type: 'heading'; text: string }
	| { type: 'para'; sentences: string[] }
	| { type: 'list'; items: string[] }
	| { type: 'table'; rows: string[] }
	| { type: 'code'; lines: string[] }
	| { type: 'rule' }
	| { type: 'fenced'; kind: 'secret' | 'gmnote'; blocks: Block[] };

const lineOf: { [K in Block['type']]: (block: Extract<Block, { type: K }>) => string } = {
	heading: (b) => `## ${b.text}`,
	para: (b) => b.sentences.join(' '),
	list: (b) => b.items.map((item) => `- ${item}`).join('\n'),
	table: (b) => ['| Who | What |', '|---|---|', ...b.rows.map((r) => `| ${r} | x |`)].join('\n'),
	code: (b) => ['```', ...b.lines, '```'].join('\n'),
	rule: () => '---',
	fenced: (b) => `:::${b.kind}\n${render(b.blocks)}\n:::`
};
function render(blocks: readonly Block[]): string {
	return blocks.map((block) => lineOf[block.type](block as never)).join('\n\n');
}

/** Each line of `body` with the heading it is under and whether a secret block holds it, as the
 * players' side of the product reads it. */
function read(body: string) {
	const lines: { line: string; section: string; hidden: boolean }[] = [];
	let section = '';
	for (const segment of splitSecretBlocks(body)) {
		for (const line of segment.text.split('\n')) {
			if (line.startsWith('## ')) section = line;
			else lines.push({ line, section, hidden: segment.kind !== 'body' });
		}
	}
	return lines;
}

const saidIn = (body: string) =>
	read(body).flatMap(({ line, section, hidden }) =>
		[...line.matchAll(/[A-Z][a-z]+ \d+ is so\./g)].map(([text]) => ({ text, section, hidden }))
	);

const count = (body: string, line: RegExp) => body.split('\n').filter((l) => line.test(l)).length;

describe('a draft that rewrites, on an entry the GM has added to', () => {
	const note = (text: string) => `:::gmnote\n${text}\n:::`;

	it('keeps a sentence it moves out of a rewritten line, whatever the entry gained', () => {
		const result = rebaseBody(
			note('- Alpha stays.'),
			note('Bravo stays.\n- Charlie stays. Alpha stays.'),
			note('- Alpha stays.\nDelta stays.')
		);
		for (const name of ['Alpha', 'Bravo', 'Charlie', 'Delta']) {
			expect(result).toContain(`${name} stays.`);
		}
		// Added inside the rewritten line, there is no telling which of the new lines it is on.
		expect(
			rebaseBody(
				note('- Alpha stays.'),
				note('Bravo stays.\n- Charlie stays. Alpha stays.'),
				note('- Alpha stays. Delta stays.')
			)
		).toBeNull();
	});

	it("refuses rather than carry the GM's sentence to a paragraph the draft adds", () => {
		const before = 'He sails.\n\nThe port is cold.';
		const now = 'He sails. He owes me.\n\nThe port is cold.';
		const after = 'A new start.\n\nHe sails at night.\n\nThe port is cold.';
		expect(rebaseBody(before, after, now)).toBeNull();
		// Rewritten on its own line alone, the GM's sentence stays beside it.
		expect(rebaseBody(before, before.replace('sails.', 'sails at night.'), now)).toBe(
			'He sails at night. He owes me.\n\nThe port is cold.'
		);
	});

	// A rewrite, a line added above, a sentence moved to another item, one added at a line's end.
	it("keeps every sentence, and the GM's beside the one it followed", () => {
		type Line = { item: boolean; hidden: boolean; sentences: string[] }[];
		const write = (blocks: Line[]) =>
			blocks
				.map((block) => {
					const lines = block.map((line) => (line.item ? '- ' : '') + line.sentences.join(' '));
					return block[0]!.hidden ? note(lines.join('\n')) : lines.join('\n');
				})
				.join('\n\n');
		let made = 0;
		for (let seed = 1; seed <= 3000; seed++) {
			const next = random(seed);
			const upTo = (n: number) => Math.floor(next() * n);
			let said = 0;
			const sentence = (word: string) => `${word} ${said++} is so.`;
			const base: Line[] = Array.from({ length: 1 + upTo(4) }, () => {
				const item = upTo(2) === 0;
				const hidden = upTo(3) === 0;
				return Array.from({ length: item ? 1 + upTo(3) : 1 }, () => ({
					item,
					hidden,
					sentences: Array.from({ length: 1 + upTo(2) }, () => sentence('Base'))
				}));
			});
			const copy = () =>
				base.map((block) => block.map((l) => ({ ...l, sentences: [...l.sentences] })));
			const lineOfSentence = (blocks: Line[], text: string) =>
				blocks.flat().find((l) => l.sentences.includes(text));
			const some = () => {
				const block = base[upTo(base.length)]!;
				const line = block[upTo(block.length)]!;
				return line.sentences[upTo(line.sentences.length)]!;
			};

			const gm = copy();
			const followed = new Map<string, string>();
			for (let i = 1 + upTo(2); i > 0; i--) {
				const after = some();
				const line = lineOfSentence(gm, after)!;
				const mine = sentence('Gm');
				line.sentences.splice(line.sentences.indexOf(after) + 1, 0, mine);
				followed.set(mine, after);
			}

			const draft = copy();
			const became = new Map<string, string>();
			for (let i = 1 + upTo(3); i > 0; i--) {
				const target = some();
				const line = lineOfSentence(draft, target);
				const what = upTo(4);
				if (what === 0 && line) {
					const text = sentence('Draft');
					line.sentences[line.sentences.indexOf(target)] = text;
					became.set(target, text);
				} else if (what === 1) {
					const block = { item: false, hidden: false, sentences: [sentence('New')] };
					draft.splice(upTo(draft.length + 1), 0, [block]);
				} else if (what === 2 && line?.item) {
					const block = draft.find((b) => b.includes(line))!;
					const { hidden } = line;
					block.splice(
						block.indexOf(line),
						1,
						{ item: false, hidden, sentences: [sentence('Bravo')] },
						{ item: true, hidden, sentences: [sentence('Charlie'), ...line.sentences] }
					);
				} else line?.sentences.push(sentence('More'));
			}

			const [before, after, current] = [write(base), write(draft), write(gm)];
			const result = rebaseBody(before, after, current);
			if (result === null) continue;
			made++;
			const what = `seed ${seed}\n--- before\n${before}\n--- draft\n${after}\n--- now\n${current}\n--- result\n${result}`;
			const got = saidIn(result);
			for (const { text, hidden } of [...saidIn(after), ...saidIn(current)]) {
				const here = got.filter((one) => one.text === text);
				// What the draft rewrote is gone; everything else is there.
				if (!became.has(text) || saidIn(after).some((one) => one.text === text)) {
					expect(here.length, `${text}\n${what}`).toBeGreaterThan(0);
				}
				if (hidden)
					expect(
						here.every((one) => one.hidden),
						`${text}\n${what}`
					).toBe(true);
			}
			const lines = read(result).map((one) => one.line);
			for (const [mine, first] of followed) {
				const now = became.get(first) ?? first;
				expect(
					lines.some((line) => line.includes(mine) && line.includes(now)),
					`${mine} beside ${now}\n${what}`
				).toBe(true);
			}
		}
		// Refusing everything would keep every sentence too.
		expect(made).toBeGreaterThan(900);
	}, 60_000);
});

describe('several additions to one entry', () => {
	it('all go in, in any order, each where it was written', () => {
		for (let seed = 1; seed <= 3000; seed++) {
			const next = random(seed);
			const upTo = (n: number) => Math.floor(next() * n);
			const pick = <T>(from: readonly T[]) => from[upTo(from.length)]!;
			let said = 0;
			const sentence = (word = 'Base') => `${word} ${said++} is so.`;
			// A few lines said by several lists, and several times.
			const common = ['Rope 900 is so.', 'Salt 901 is so.'];

			const leaf = (): Block => {
				switch (upTo(6)) {
					case 0:
						return { type: 'list', items: [pick(common), ...(upTo(2) ? [pick(common)] : [])] };
					case 1:
						return { type: 'table', rows: [sentence('Row')] };
					case 2:
						return { type: 'code', lines: [`code ${said++}`, ...(upTo(2) ? ['go'] : [])] };
					case 3:
						return { type: 'rule' };
					default:
						return {
							type: 'para',
							sentences: Array.from({ length: 1 + upTo(3) }, () => sentence())
						};
				}
			};
			const base: Block[] = [];
			for (let i = upTo(6); i > 0; i--) {
				if (!upTo(4)) base.push({ type: 'heading', text: `Part ${said++}` });
				if (!upTo(4)) {
					const blocks = Array.from({ length: 1 + upTo(2) }, leaf).filter((b) => b.type !== 'rule');
					if (blocks.length)
						base.push({ type: 'fenced', kind: upTo(2) ? 'secret' : 'gmnote', blocks });
				} else base.push(leaf());
			}
			const before = render(base);

			/** Sentences two drafts may both say. */
			const shared = ['Twin 800 is so.', 'Twin 801 is so.'];
			const drafts = Array.from({ length: 2 + upTo(3) }, () => {
				const blocks = structuredClone(base);
				const fresh = () => (upTo(5) ? sentence('New') : pick(shared));
				/** Lines this draft wrote that must stand whole, and sentences with the one they
				 * were written beside. */
				const whole: string[] = [];
				const beside: [string, string][] = [];
				const every = (list: Block[]): { list: Block[]; block: Block }[] =>
					list.flatMap((block) => [
						{ list, block },
						...(block.type === 'fenced' ? every(block.blocks) : [])
					]);
				const added = sentence('Own');
				const places = every(blocks);
				const place = places.length ? pick(places) : null;
				const shape = upTo(6);
				if (place?.block.type === 'para' && shape < 3) {
					const { sentences } = place.block;
					const at = shape === 0 ? 0 : upTo(sentences.length + 1);
					beside.push([added, sentences[at === 0 ? 0 : at - 1]!]);
					sentences.splice(at, 0, added);
				} else if (place?.block.type === 'list' && shape < 4) {
					const item = fresh();
					place.block.items.splice(upTo(place.block.items.length + 1), 0, item);
					whole.push(`- ${item}`);
				} else if (place?.block.type === 'table' && shape < 4) {
					const row = fresh();
					place.block.rows.splice(1 + upTo(place.block.rows.length), 0, row);
					whole.push(`| ${row} | x |`);
				} else if (place?.block.type === 'code' && shape < 4) {
					const line = `code ${said++}`;
					place.block.lines.push(line);
					whole.push(line);
				} else {
					const paragraph: Block = { type: 'para', sentences: [fresh()] };
					whole.push(lineOf.para(paragraph as never));
					const kind = shape === 4 ? (upTo(2) ? 'secret' : 'gmnote') : null;
					const block: Block = kind ? { type: 'fenced', kind, blocks: [paragraph] } : paragraph;
					if (place && upTo(2)) {
						// Before any block, at the start of a secret one included.
						const at = place.list.indexOf(place.block) + upTo(2);
						place.list.splice(at, 0, kind && place.list !== blocks ? paragraph : block);
					} else if (!upTo(4)) {
						blocks.push({ type: 'heading', text: `Part ${said++}` }, block);
					} else blocks.push(block);
				}
				return { after: render(blocks), whole, beside };
			});

			const order = drafts.map((draft) => ({ draft, at: next() })).sort((a, b) => a.at - b.at);
			let current = before;
			for (const { draft } of order) {
				const result = rebaseBody(before, draft.after, current);
				const what = `seed ${seed}\n--- before\n${before}\n--- draft\n${draft.after}\n--- current\n${current}`;
				expect(result, what).not.toBeNull();
				current = result!;
			}
			const what = `seed ${seed}\n--- before\n${before}\n--- drafts\n${drafts.map((d) => d.after).join('\n=====\n')}\n--- result\n${current}`;

			// Every sentence is there, under its heading, and nothing hidden has come out.
			const meant = [before, ...drafts.map((draft) => draft.after)].flatMap(saidIn);
			const got = saidIn(current);
			for (const { text, section } of meant) {
				const here = got.filter((one) => one.text === text && one.section === section);
				expect(here.length, `${text} under "${section}"\n${what}`).toBeGreaterThan(0);
				const open = meant.some((m) => m.text === text && m.section === section && !m.hidden);
				if (!open) {
					expect(
						here.every((one) => one.hidden),
						`${text} in the open\n${what}`
					).toBe(true);
				}
			}
			for (const one of got) {
				if (/^(Own|New)/.test(one.text)) {
					expect(
						got.filter((g) => g.text === one.text && g.section === one.section),
						what
					).toEqual([one]);
				}
			}
			// The structure still parses, and no line is fused with another.
			expect(count(current, /^:::(secret|gmnote)$/), what).toBe(count(current, /^:::$/));
			expect(count(current, /^```$/) % 2, what).toBe(0);
			const lines = current.split('\n');
			const known = new Set([before, ...drafts.map((d) => d.after)].join('\n').split('\n'));
			for (const [i, line] of lines.entries()) {
				const prose = /^([A-Z][a-z]+ \d+ is so\.)( [A-Z][a-z]+ \d+ is so\.)*$/.test(line);
				expect(line === '' || prose || known.has(line), `fused: "${line}"\n${what}`).toBe(true);
				if (line.startsWith('| ') && line !== '| Who | What |') {
					expect(lines[i - 1]!.startsWith('|'), `a row left its table: ${line}\n${what}`).toBe(
						true
					);
				}
			}
			for (const draft of drafts) {
				// A line two drafts share is said once, by whichever came first.
				for (const line of draft.whole.filter((one) => !one.includes('Twin'))) {
					expect(lines, what).toContain(line);
				}
				for (const [added, neighbour] of draft.beside) {
					expect(
						lines.some((line) => line.includes(added) && line.includes(neighbour)),
						`${added} left ${neighbour}\n${what}`
					).toBe(true);
				}
			}
		}
	}, 60_000);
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
