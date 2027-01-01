/**
 * The two judges: vision models of two makers, neither of which has an arm. Each gets the
 * pictures and a fixed question, never a model's name or a file's.
 */
import { generateText, Output } from 'ai';
import type { z } from 'zod';
import { createGateway } from '@canonry/ai';
import { requireEnv } from '../../env.js';
import { checkGatewayFloor } from './ledger.js';
import { gatewayBalance, gatewayCost, type Money } from './providers.js';

export const JUDGE_MODELS = ['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'] as const;

/** Far above what a verdict on two pictures bills at these models' prices. */
const VERDICT_RESERVE_USD = 0.01;

export interface Question<T> {
	text: string;
	/** JPEG, in the order the text numbers them. */
	images: readonly Buffer[];
	schema: z.ZodType<T>;
}

export async function judge<T>(
	money: Money,
	model: string,
	question: Question<T>,
	label: string
): Promise<T> {
	requireEnv('AI_GATEWAY_API_KEY');
	checkGatewayFloor(await gatewayBalance(), VERDICT_RESERVE_USD);
	const settle = money.study.reserve('gateway', VERDICT_RESERVE_USD, label);
	const settleDay = money.day.reserve(VERDICT_RESERVE_USD);
	const result = await generateText({
		model: createGateway().languageModel(model),
		output: Output.object({ schema: question.schema }),
		maxOutputTokens: 4000,
		maxRetries: 1,
		providerOptions: { gateway: { disallowPromptTraining: true } },
		messages: [
			{
				role: 'user',
				content: [
					{ type: 'text', text: question.text },
					...question.images.map((data) => ({
						type: 'file' as const,
						data,
						mediaType: 'image/jpeg'
					}))
				]
			}
		]
	});
	const billed = gatewayCost(result.providerMetadata) ?? VERDICT_RESERVE_USD;
	settle(billed);
	settleDay(billed);
	return result.output;
}

export const PICTURE_QUESTION = (description: string) =>
	`You check illustrations for a tabletop role-playing wiki. Picture 1 is a reference of the wanted art style. Picture 2 was made from this description: "${description}". Judge picture 2 strictly. Look closely for stray letters, signatures and malformed hands.`;

export const RETOUCH_QUESTION = (instruction: string) =>
	`You check an image edit. Picture 1 is the original. Picture 2 should be the same picture with only this change: "${instruction}" Judge strictly: compare the face, the style, the pose, the clothes, the objects and the framing one by one.`;

export const COHERENCE_QUESTION =
	'The picture shows several illustrations side by side, separated by white gaps. They will illustrate entries of the same wiki.';
