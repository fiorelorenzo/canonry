/**
 * The speech check of a generated sound: a listening model is asked whether it hears words. It
 * receives the generated audio and nothing else.
 */
import { generateObject } from 'ai';
import { resolveModel, withQuota } from '@canonry/ai';
import type { Db } from '@canonry/db';
import { z } from 'zod';
import type { LanguageModelFactory } from './layers.js';

export const AUDIO_LISTEN_OPERATION = 'audio.listen';

export interface HearsWordsInput {
	db: Db;
	/** The product's own composition root, which reaches models through `createGateway`. */
	languageModel: LanguageModelFactory;
	audio: Uint8Array;
	userId: string;
	universeId: string | null;
}

export async function hearsWords(input: HearsWordsInput): Promise<boolean> {
	const model = await resolveModel(input.db, 'cheap');
	const languageModel = input.languageModel(model.provider, model.modelId);
	const result = await withQuota(
		input.db,
		model,
		{
			userId: input.userId,
			universeId: input.universeId,
			agent: 'media',
			operation: AUDIO_LISTEN_OPERATION
		},
		() =>
			generateObject({
				model: languageModel,
				schema: z.object({
					words: z
						.boolean()
						.describe(
							'True only if a voice can be heard saying or singing words of some language. A murmur, laughter, a shout or a hum without words is false.'
						)
				}),
				messages: [
					{
						role: 'user',
						content: [
							{ type: 'text', text: 'Listen to this sound. Can you hear spoken or sung words?' },
							{ type: 'file', data: input.audio, mediaType: 'audio/mpeg' }
						]
					}
				]
			}),
		{
			extractUsage: (result) => ({
				inputTokens: result.usage.inputTokens ?? 0,
				outputTokens: result.usage.outputTokens ?? 0
			})
		}
	);
	return result.object.words;
}
