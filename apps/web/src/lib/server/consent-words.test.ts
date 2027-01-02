/** LOR-1263: the words of consent name who gets the sound and who gets the text, the same
 * everywhere, and change with the models. */
import { describe, expect, it } from 'vitest';
import { recipientsOf, type Recipients } from '@canonry/import';
import { consentWording, preparedPrivacySentences } from './consent-words.ts';
import { db } from './db.ts';

/** What is read aloud and on a player's phone names the companies; the full notice and the GM's
 * text name the models too. */
const surfaces = (language: 'en' | 'it', to: Recipients) => {
	const { words } = consentWording(language, to);
	return {
		short: [words.player.who, words.saidAloud.gm],
		full: [words.gm.recipients, preparedPrivacySentences(language, to).join('\n')]
	};
};

describe('who the words of consent name', () => {
	it('is whoever the model rows call, on every surface and in both languages', async () => {
		const to = await recipientsOf(db());
		expect(to.sound.provider).toBe('microsoft');
		expect(to.text.provider).toBe('openai');
		for (const language of ['en', 'it'] as const) {
			const { short, full } = surfaces(language, to);
			for (const text of [...short, ...full]) {
				for (const name of ['Vercel', 'Microsoft', 'OpenAI']) expect(text).toContain(name);
			}
			for (const model of [to.sound.model, to.text.model]) {
				for (const text of full) expect(text).toContain(model);
				for (const text of short) expect(text).not.toContain(model);
			}
		}
	});

	it('changes, with its version, when a model changes', async () => {
		const to = await recipientsOf(db());
		const moved = { ...to, text: { provider: 'anthropic', model: 'another-model' } };
		for (const language of ['en', 'it'] as const) {
			const after = consentWording(language, moved);
			expect(after.version).not.toBe(consentWording(language, to).version);
			const { short, full } = surfaces(language, moved);
			for (const text of [...short, ...full]) {
				expect(text).toContain('Anthropic');
				expect(text).not.toContain('OpenAI');
			}
		}
	});
});
