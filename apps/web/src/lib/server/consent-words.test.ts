/** LOR-1263: the words of consent name who gets the sound and who gets the text, the same
 * everywhere, and change with the models. */
import { describe, expect, it } from 'vitest';
import { recipientsOf, type Recipients } from '@canonry/import';
import { consentWording, preparedPrivacySentences } from './consent-words.ts';
import { db } from './db.ts';

const everywhere = (language: 'en' | 'it', to: Recipients) => {
	const { words } = consentWording(language, to);
	return [
		words.player.who,
		words.gm.recipients,
		words.saidAloud.gm,
		preparedPrivacySentences(language, to).join('\n')
	];
};

describe('who the words of consent name', () => {
	it('is whoever the model rows call, on every surface and in both languages', async () => {
		const to = await recipientsOf(db());
		expect(to.sound.provider).toBe('microsoft');
		expect(to.text.provider).toBe('openai');
		for (const language of ['en', 'it'] as const) {
			for (const text of everywhere(language, to)) {
				for (const name of ['Vercel', 'Microsoft', 'OpenAI', to.sound.model, to.text.model]) {
					expect(text).toContain(name);
				}
			}
		}
	});

	it('changes, with its version, when a model changes', async () => {
		const to = await recipientsOf(db());
		const moved = { ...to, text: { provider: 'anthropic', model: 'another-model' } };
		for (const language of ['en', 'it'] as const) {
			const after = consentWording(language, moved);
			expect(after.version).not.toBe(consentWording(language, to).version);
			for (const text of everywhere(language, moved)) {
				expect(text).toContain('Anthropic');
				expect(text).not.toContain('OpenAI');
			}
		}
	});
});
