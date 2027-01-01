import { describe, expect, it } from 'vitest';
import { withArticle } from './italian.js';
import { messages } from './index.ts';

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

describe('why an entry was touched', () => {
	it('names the link the way the links are named, never by its key', () => {
		const said = messages('it').proposals.evidence.reasonRelation('located_in', 1);
		expect(said).not.toContain('located_in');
		expect(said).toContain(messages('it').relationTypeLabel('located_in')!.label);
	});
});
