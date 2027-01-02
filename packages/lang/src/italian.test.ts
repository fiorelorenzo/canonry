import { describe, expect, it } from 'vitest';
import { contractArticles, withArticle } from './italian.js';
import { resolveMentionName } from './mentions.js';

describe('withArticle', () => {
	it('fuses a preposition with the article a name opens with', () => {
		expect(withArticle('di', 'Il Faro Cieco')).toBe('del Faro Cieco');
		expect(withArticle('su', 'La Casa')).toBe('sulla Casa');
		expect(withArticle('a', 'Lo Scoglio')).toBe('allo Scoglio');
		expect(withArticle('in', 'Le Saline di Vetro')).toBe('nelle Saline di Vetro');
		expect(withArticle('da', 'L’Aquila')).toBe('dall’Aquila');
	});

	it('leaves a name with no article as it is', () => {
		expect(withArticle('di', 'Iselde')).toBe('di Iselde');
		expect(withArticle('a', 'Lago Nero')).toBe('a Lago Nero');
	});
});

describe('contractArticles', () => {
	it('fuses the preposition before a link, and the link still names the entry', () => {
		const text = contractArticles('La cuoca del [[Il Faro]] scende da [[La Casa]].');
		expect(text).toBe('La cuoca del [[Faro]] scende dalla [[Casa]].');
		const targets = [{ name: 'Il Faro', slug: 'il-faro', aliases: [] }];
		expect(resolveMentionName('Faro', targets)?.slug).toBe('il-faro');
	});

	it('fuses plain prose, a capitalised preposition and an elided article', () => {
		expect(contractArticles('Di Il Faro si parla a L’Aquila.')).toBe(
			'Del Faro si parla all’Aquila.'
		);
	});

	it('touches nothing that is not a preposition before a name’s article', () => {
		const text = 'Vive con Il Corvo, di la verità a La gente e in la mattina.';
		expect(contractArticles(text)).toBe(text);
	});
});
