/**
 * LOR-1994: the entry page sends only the names its text uses, and writing fetches the rest. The
 * list it fetches must keep guardrail 6 for the players' preview, and the subset must resolve a
 * name as the whole list would.
 */
import { resolveMentionName } from '@canonry/lang';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	entryNameRows,
	publicMentionTargetsFrom,
	targetsNamed,
	type GmMentionTarget
} from '#lib/server/players.ts';
import { fetchEntryNames, withPageNames } from './entry-names.ts';

const entry = (
	name: string,
	alias: string,
	visibility: GmMentionTarget['visibility'],
	revealed: boolean
): GmMentionTarget => ({
	name,
	slug: name.toLowerCase().replaceAll(' ', '-'),
	aliases: [{ text: alias, language: 'en' }],
	visibility,
	revealed
});

const WORLD = [
	entry('Corvin Ashe', 'the Ledger’s man', 'revealable', true),
	entry('The Gilded Rat', 'the inn', 'revealable', false),
	entry('Mother Sennah', 'the inn', 'gm_only', false),
	entry('Aldric Vane', 'Captain Vane', 'revealable', true)
];

afterEach(() => vi.unstubAllGlobals());

describe('the names of an entry page', () => {
	it('sends every entry a written name could mean, however it is written', () => {
		const written = ['the inn', "THE LEDGER'S MAN"];
		const sent = targetsNamed(WORLD, written);
		expect(sent.map((target) => target.name)).toEqual([
			'Corvin Ashe',
			'The Gilded Rat',
			'Mother Sennah'
		]);
		for (const name of written) {
			expect(resolveMentionName(name, sent)).toBe(resolveMentionName(name, WORLD));
		}
	});

	it('gives the players preview what a reveal would link, and no more', async () => {
		vi.stubGlobal('fetch', async () => Response.json(entryNameRows(WORLD)));
		const read = await fetchEntryNames('valdoria');
		expect(read?.all.map((target) => target.name)).toEqual(WORLD.map((target) => target.name));
		expect(read?.players).toEqual(publicMentionTargetsFrom(WORLD));
		expect(read?.players.map((target) => [target.name, target.aliases.length])).toEqual([
			['Corvin Ashe', 1],
			['The Gilded Rat', 0],
			['Aldric Vane', 1]
		]);
	});

	it('puts what the page has now over a list read before it', () => {
		const read = [
			{ name: 'Old Name', slug: 'corvin', aliases: [] },
			{ name: 'Aldric Vane', slug: 'aldric', aliases: [] }
		];
		const page = [
			{ name: 'Corvin Ashe', slug: 'corvin', aliases: [] },
			{ name: 'The New Inn', slug: 'new-inn', aliases: [] }
		];
		expect(withPageNames(read, page).map((target) => target.name)).toEqual([
			'Corvin Ashe',
			'Aldric Vane',
			'The New Inn'
		]);
		expect(withPageNames(undefined, page)).toBe(page);
	});

	it('keeps what the page has when the list cannot be read', async () => {
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('offline');
		});
		expect(await fetchEntryNames('valdoria')).toBeNull();
	});
});
