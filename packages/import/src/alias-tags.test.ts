import { describe, expect, it } from 'vitest';
import {
	aliasLanguagesFromFrontmatter,
	tagAliasesFromSource,
	withoutFiling
} from './alias-tags.js';

const exported = (frontmatter: string) => `---\n${frontmatter}\n---\n\n# Body\n`;

describe('aliasLanguagesFromFrontmatter', () => {
	it('reads the alias_languages line of a Canonry export, keyed by the folded alias text', () => {
		const tags = aliasLanguagesFromFrontmatter(
			exported(
				'name: "The Gilded Rat"\naliases: ["Il Ratto Dorato", "Gilded Rat Tavern"]\nalias_languages: {"Il  Ratto Dorato":"it","Gilded Rat Tavern":"EN-gb"}\nslug: "x"'
			)
		);
		expect([...tags]).toEqual([
			['il ratto dorato', 'it'],
			['gilded rat tavern', 'en']
		]);
	});

	it.each([
		['no source', undefined],
		['no frontmatter', '# Il Ratto Dorato\n\nalias_languages: {"x":"it"}\n'],
		['frontmatter without the line', exported('aliases: ["x"]')],
		['a line that is not JSON', exported('alias_languages: [x, y]')],
		['a line that is a list', exported('alias_languages: ["x"]')],
		// The line sits in the body, not the frontmatter: a note that quotes one is not a tag.
		['the line only in the body', `---\nname: "x"\n---\n\nalias_languages: {"x":"it"}\n`]
	])('reads nothing from %s', (_label, source) => {
		expect(aliasLanguagesFromFrontmatter(source).size).toBe(0);
	});

	it('drops a language that is not a subtag and keeps the rest', () => {
		const tags = aliasLanguagesFromFrontmatter(
			exported('alias_languages: {"a":"italian","b":"it","c":null}')
		);
		expect([...tags]).toEqual([['b', 'it']]);
	});
});

describe('tagAliasesFromSource', () => {
	it('writes a tagged alias as an object and an untagged one as the plain text it was', () => {
		const tags = new Map([['il ratto dorato', 'it']]);
		expect(tagAliasesFromSource(['Il Ratto Dorato', 'the Rat'], tags)).toEqual([
			{ text: 'Il Ratto Dorato', language: 'it' },
			'the Rat'
		]);
		expect(tagAliasesFromSource(['the Rat'], new Map())).toEqual(['the Rat']);
	});
});

describe('withoutFiling (LOR-2259)', () => {
	const page = '---\ntags: ["tavern", "watch-haunt"]\ntype: place\n---\n# The Gilded Rat\n';

	it('drops a sentence that only says how the page is tagged', () => {
		expect(withoutFiling('An inn in the Lantern Quarter.\n\nTagged as a watch haunt.', page)).toBe(
			'An inn in the Lantern Quarter.'
		);
	});

	it('keeps a sentence that says more than the tags, and a page with none', () => {
		const said = 'The guard tagged the tavern with red paint.';
		expect(withoutFiling(said, page)).toBe(said);
		expect(withoutFiling('Tagged as a watch haunt.', '# No frontmatter\n')).toBe(
			'Tagged as a watch haunt.'
		);
	});
});
