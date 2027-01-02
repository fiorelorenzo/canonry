/**
 * LOR-2279: a text is said in plain words wherever it is not drawn. Every function that says one
 * is given an entry holding everything Markdown can hold, and none of its marks may come out.
 */
import { plainWords } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import { excerptOf } from '../routes/w/[universe]/sessions/_server/campaign.ts';
import { plainPreview } from './components/entries/plain-preview.ts';
import { mentionPreviewExcerpt, withoutCoverPicture } from './markdown.ts';

const BODY = [
	'![image](/w/w/e/faro/media/9f2a =100%) Il faro di [[Capo Sale]] guarda il [porto](/w/w/e/porto).',
	'## Chi ci lavora',
	'- **Bren**, il guardiano\n- *Mira*, sua figlia',
	'> Di notte si sente il mare.',
	'| Nome | Valore |\n| --- | ---: |\n| Olio | 3 |',
	':::secret\nBren è il traditore.\n:::',
	':::gmnote\nDomanda di Mira.\n:::',
	'![](/w/w/e/faro/media/77 =33%)\n---'
].join('\n\n');

const MARKS = ['![', '](', '|---', '| ---', '##', ':::', '**', '[[', '/media/'];

const SAID: Record<string, (body: string) => string> = {
	'the words of the text': (body) => plainWords(body),
	'what players read of it': (body) => plainWords(body, { players: true }),
	'the list preview': (body) => plainPreview(body),
	'the card of a name': (body) => mentionPreviewExcerpt(body, 1000),
	'the line under a scene': (body) => excerptOf(body)
};

describe('a text said in plain words', () => {
	for (const [where, say] of Object.entries(SAID)) {
		it(`carries no Markdown to ${where}`, () => {
			for (const body of [BODY, BODY.slice(0, 60), ...BODY.split('\n\n')]) {
				const said = say(body);
				for (const mark of MARKS) expect(said, `${mark} in ${said}`).not.toContain(mark);
			}
		});
	}

	it('keeps every word, a table and a list readable', () => {
		const said = plainWords(BODY);
		expect(said).toContain('Il faro di Capo Sale guarda il porto.');
		expect(said).toContain('Chi ci lavora Bren, il guardiano; Mira, sua figlia');
		expect(said).toContain('Nome · Valore; Olio · 3');
		expect(said).not.toContain('image');
	});

	it('leaves what is hidden out of what players read', () => {
		expect(plainWords(BODY, { players: true })).not.toContain('traditore');
		expect(plainPreview(BODY)).not.toContain('Domanda');
	});
});

describe('the cover over a text', () => {
	const img = '<img src="/w/w/e/x/media/c" alt="">';
	it('is not drawn again, and what shares its paragraph stays whole', () => {
		expect(withoutCoverPicture(`<p>${img}</p><p>a</p>`, 'c')).toBe('<p>a</p>');
		expect(withoutCoverPicture(`<p>${img} a</p>`, 'c')).toBe('<p> a</p>');
		expect(withoutCoverPicture(`<p>a ${img}</p>`, 'c')).toBe('<p>a </p>');
	});
});
