/**
 * What is asked of every arm. The three subjects are the same in every style (they double as
 * the example pictures of the winner's styles), and the retouches are the ones the product
 * needs: one change to an existing picture, everything else kept.
 */
import { composePrompt, composeRegeneratePrompt } from '@canonry/media';
import { styleOf } from './styles.js';

export type Aspect = '3:4' | '16:9';

export interface Subject {
	id: 'woman' | 'inn' | 'ledger';
	name: string;
	description: string;
	feature: 'portrait' | 'scene';
	aspect: Aspect;
}

/** Aspect ratios are the product's own for a character, a place and an item. */
export const SUBJECTS: readonly Subject[] = [
	{
		id: 'woman',
		name: 'Mother Sennah',
		description:
			'An old innkeeper, grey hair pinned up, in a plain dark buttoned jacket. She reads a worn ledger at a wooden table, both hands on the book.',
		feature: 'portrait',
		aspect: '3:4'
	},
	{
		id: 'inn',
		name: 'The Gilded Rat',
		description:
			'An old harbour inn at dusk, a lantern over the door, wet cobblestones, boats behind. Nobody is about.',
		feature: 'scene',
		aspect: '16:9'
	},
	{
		id: 'ledger',
		name: "The smugglers' ledger",
		description:
			'A thick old account book bound in cracked leather with a broken brass clasp, lying on a plain wooden table. Nobody is about.',
		feature: 'portrait',
		aspect: '3:4'
	}
];

/** The picture every retouch starts from, one per style. */
export const BASE_DESCRIPTION =
	'An old innkeeper, grey hair pinned up, in a plain dark buttoned jacket. She sits at a wooden table reading a worn book held in both hands, looking down at it. A brown rat sits on the table in front of the book.';

export function subjectPrompt(subject: Subject, styleSlug: string, refs: number): string {
	const prompt = composePrompt({
		name: subject.name,
		description: subject.description,
		styleModifier: styleOf(styleSlug).words,
		feature: subject.feature
	});
	if (refs === 0) return prompt;
	const pictures = refs === 1 ? 'the reference picture' : `the ${refs} reference pictures`;
	return `${prompt}. Draw it in exactly the artistic style of ${pictures}: the same medium, line, palette and surface. Take nothing else from ${refs === 1 ? 'it' : 'them'}: not the subject and not the composition.`;
}

export function basePrompt(styleSlug: string): string {
	return composePrompt({
		name: 'Mother Sennah',
		description: BASE_DESCRIPTION,
		styleModifier: styleOf(styleSlug).words,
		feature: 'portrait'
	});
}

/** The parts of a base picture a retouch may change, labelled by hand per base picture. */
export type Region = 'face' | 'rat' | 'torso';

export interface Retouch {
	id: string;
	/** The style of the base picture it is asked on in round two. */
	style: string;
	instruction: string;
	/** What may change. Null: the whole picture does (the light), and only the drawing's place
	 * can be checked without a judge. */
	changes: Region | null;
}

export const RETOUCHES: readonly Retouch[] = [
	{
		id: 'night',
		style: 'ink-wash',
		instruction: 'It is night now: the room is dark, lit only by one candle on the table.',
		changes: null
	},
	{
		id: 'looks-at-us',
		style: 'painterly-fantasy',
		instruction: 'She looks up from the book, straight at the viewer.',
		changes: 'face'
	},
	{
		id: 'no-rat',
		style: 'woodcut',
		instruction: 'Remove the rat from the table.',
		changes: 'rat'
	},
	{
		id: 'older-scar',
		style: 'graphic-novel',
		instruction: 'Make her older, with a long scar across her left cheek.',
		changes: 'face'
	},
	{
		id: 'only-face',
		style: 'cinematic-photo',
		instruction:
			'Change only her face: she is now laughing. Hands, clothes, book, rat and room stay as they are.',
		changes: 'face'
	},
	{
		id: 'shawl',
		style: 'stained-glass',
		instruction: 'Put a red wool shawl around her shoulders.',
		changes: 'torso'
	}
];

/** The retouch whose result is cut back to the marked region by code. */
export const MARKED: Retouch = {
	id: 'spectacles',
	style: 'ink-wash',
	instruction: 'She now wears small round spectacles.',
	changes: 'face'
};

/** A second retouch on the result of the first, both ids of `RETOUCHES`: the candle-lit night,
 * asked of the picture whose rat is already gone. */
export const CHAIN = { from: 'no-rat', then: 'night' } as const;

export function retouchPrompt(instruction: string): string {
	return `Edit this picture. Change only this: ${instruction} Keep everything else exactly as it is: the same people and faces, the same drawing style, palette, framing and composition. Add no lettering, signature or border.`;
}

/** Today's retouch (`composeRegeneratePrompt`): a new picture from the text, which never sees
 * the old one. What a model with no edit input can do. */
export function regeneratePrompt(styleSlug: string, instruction: string): string {
	return composeRegeneratePrompt({ priorPrompt: basePrompt(styleSlug), instruction });
}
