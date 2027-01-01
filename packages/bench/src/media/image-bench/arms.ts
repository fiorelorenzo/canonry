/**
 * The short list (LOR-2270, `docs/models.md`): how each model is called and what one picture of
 * about a megapixel is listed at. Prices were read on 1 January 2027 from the gateway's
 * `/v1/models` and from each model's Replicate page.
 */
import type { Aspect } from './cases.js';

export interface GatewayImageArm {
	api: 'gateway-image';
	/** Extra arguments of `generateImage` for this model. */
	args(aspect: Aspect): {
		size?: `${number}x${number}`;
		aspectRatio?: `${number}:${number}`;
		providerOptions?: Record<string, Record<string, string | number | boolean>>;
	};
}

export interface GatewayLanguageArm {
	api: 'gateway-language';
}

export interface ReplicateArm {
	api: 'replicate';
	input(prompt: string, images: readonly string[], aspect: Aspect): Record<string, unknown>;
}

export type Arm = (GatewayImageArm | GatewayLanguageArm | ReplicateArm) & {
	id: string;
	label: string;
	/** The gateway's `provider/model`, or Replicate's `owner/name`. */
	slug: string;
	/** Listed USD for one picture with no input picture. */
	usd: number;
	/** Added per input picture. */
	usdPerInput: number;
	/** Takes the picture to retouch and reference pictures. Without it a retouch is a new
	 * picture from the text, which is what the product does today. */
	takesImages: boolean;
	/** Whether the gateway or the provider states it does not train on what it is sent. The
	 * product asks the gateway for that on every call, so `unstated` is not usable as it is. */
	noTraining: boolean;
};

export const SIZE: Record<Aspect, `${number}x${number}`> = {
	'3:4': '864x1152',
	'16:9': '1344x768'
};

const bytedance = (
	id: string,
	label: string,
	slug: string,
	usd: number,
	usdPerInput: number
): Arm => ({
	id,
	label,
	slug,
	usd,
	usdPerInput,
	takesImages: true,
	noTraining: true,
	api: 'gateway-image',
	// BytePlus stamps a visible "AI generated" mark unless told not to.
	args: (aspect) => ({ size: SIZE[aspect], providerOptions: { bytedance: { watermark: false } } })
});

/** Cheapest first: a run that stops at a ceiling leaves the cheap half of the table. */
export const ARMS: readonly Arm[] = [
	{
		id: 'p-image',
		label: 'P-Image (today, portrait)',
		slug: 'prunaai/p-image',
		usd: 0.005,
		usdPerInput: 0,
		takesImages: false,
		noTraining: false,
		api: 'replicate',
		input: (prompt, _images, aspect) => ({ prompt, aspect_ratio: aspect })
	},
	{
		id: 'p-image-2',
		label: 'P-Image-2',
		slug: 'prunaai/p-image-2',
		usd: 0.008,
		usdPerInput: 0,
		takesImages: true,
		noTraining: false,
		api: 'replicate',
		input: (prompt, images, aspect) => ({
			prompt,
			aspect_ratio: aspect,
			megapixels: 1,
			mode: 'quality',
			...(images.length > 0 ? { images } : {})
		})
	},
	{
		id: 'muse-image-2',
		label: 'Muse Image 2',
		slug: 'meta/muse-image-2.0',
		usd: 0.01,
		usdPerInput: 0,
		takesImages: true,
		noTraining: true,
		api: 'gateway-image',
		args: (aspect) => ({ size: SIZE[aspect] })
	},
	{
		id: 'qwen-image-3.5',
		label: 'Qwen-Image 3.5',
		slug: 'alibaba/qwen-image-3.5',
		usd: 0.012,
		usdPerInput: 0.008,
		takesImages: true,
		noTraining: false,
		api: 'replicate',
		input: (prompt, images, aspect) => ({
			prompt,
			aspect_ratio: aspect,
			resolution: '1K',
			...(images.length > 0 ? { images, consistent_edit: true } : {})
		})
	},
	{
		id: 'mai-2.7-flash',
		label: 'MAI-Image 2.7 Flash',
		slug: 'microsoft/mai-image-2.7-flash',
		usd: 0.0125,
		usdPerInput: 0.002,
		takesImages: true,
		noTraining: true,
		api: 'gateway-image',
		args: (aspect) => ({ size: SIZE[aspect] })
	},
	{
		id: 'flux-3.1-fast',
		label: 'FLUX 3.1 Image (fast)',
		slug: 'bfl/flux-3.1-image',
		// Listed at 0.015 fast and 0.03 quality; the gateway billed 0.11 for each ~1 MP picture
		// of round one, whatever the shape asked.
		usd: 0.11,
		usdPerInput: 0,
		takesImages: true,
		noTraining: false,
		api: 'gateway-image',
		args: (aspect) => ({
			aspectRatio: aspect,
			providerOptions: { blackForestLabs: { mode: 'fast' }, bfl: { mode: 'fast' } }
		})
	},
	// Each input picture adds 0.008: the gateway billed 0.028 with one and 0.044 with three.
	bytedance('seedream-5.5', 'Seedream 5.5', 'bytedance/seedream-5.5', 0.02, 0.008),
	bytedance('seedream-4', 'Seedream 4 (today, place)', 'bytedance/seedream-4.0', 0.03, 0),
	{
		id: 'nano-banana-3',
		label: 'Nano Banana 3',
		slug: 'google/gemini-nano-banana-3',
		usd: 0.034,
		usdPerInput: 0.001,
		takesImages: true,
		noTraining: true,
		api: 'gateway-language'
	}
];

/** Draws the curated reference pictures and the base pictures. Deliberately none of the arms, so
 * no arm is judged against, or retouches, its own hand. */
export const REFERENCE_ARM: Arm = {
	id: 'reference',
	label: 'GPT Image 2.6 Flare (low), draws references and bases only',
	slug: 'openai/gpt-image-2.6-flare',
	usd: 0.03,
	usdPerInput: 0,
	takesImages: true,
	noTraining: true,
	api: 'gateway-image',
	args: (aspect) => ({
		size: aspect === '16:9' ? '1536x1024' : '1024x1536',
		providerOptions: { openai: { quality: 'low' } }
	})
};

export function armOf(id: string): Arm {
	const found = ARMS.find((a) => a.id === id);
	if (!found) throw new Error(`no arm "${id}", they are ${ARMS.map((a) => a.id).join(', ')}`);
	return found;
}
