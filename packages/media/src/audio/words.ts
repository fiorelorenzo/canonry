/**
 * The closed list a sound's description is made of (card 4 of the sound design). A name cannot
 * reach the generator's prompt because the prompt is composed here, by code, from words of this
 * list and of its own templates, whatever a model answered. The list holds no proper noun, and
 * grows from what was refused, by reviewed change.
 */
export const SOUND_WORDS: ReadonlySet<string> = new Set(
	`
near far distant close soft loud low high deep slow fast steady gentle heavy light faint
muffled echoing quiet calm tense dark warm cold busy crowded empty old wooden stone metal
iron steel glass leather cloth paper water fire wind rain storm thunder lightning snow ice
sea ocean wave river stream waterfall lake drip drop splash surf tide hull ship boat sail
rope deck harbor dock port forest wood tree leaf branch bird crow owl insect cricket frog
wolf dog horse cow sheep chicken animal hoof step footstep walk run crowd people voice
murmur chatter laughter laugh shout scream cry whisper chant choir sing song hum drone
pulse beat heartbeat drum percussion bell gong horn brass trumpet string violin cello
flute harp lute fiddle guitar piano organ pipe orchestra music instrumental melody rhythm
tavern inn fireplace hearth candle torch brazier crackle crackling burning mug cup plate
glasses clink clinking pour drink market stall vendor cart wheel village town city street
square alley house room hall cellar cave cavern dungeon prison cell chain lock key door
gate hinge creak creaking slam open shut knock latch floor stair wall window roof tile
bridge road path mountain hill valley field farm meadow desert sand swamp marsh bog night
day morning evening dawn dusk battle fight war sword shield blade arrow bow clash impact
blow march army soldier camp ritual ceremony temple church crypt tomb grave ghost monster
creature growl roar snarl breath wing flap bite magic spell portal machine gear forge
anvil hammer blacksmith work tool saw dig shovel explosion crash break breaking fall
rumble rustle rustling howl howling whistle rattle rattling scrape scraping grind squeak
buzz ring ringing toll tolling gust breeze air ambience atmosphere background sound noise
silence echo reverb ominous eerie mysterious peaceful cheerful lively solemn sad joyful
epic heroic danger suspense horror dread adventure travel journey sleep rest feast
celebration parade flag cannon gun engine steam clock tick ticking page book quill coin
bag chest treasure bone skull blood web spider rat snake bat bee fly swarm mud gravel
grass puddle fountain well bucket boil bubbling cauldron kitchen knife chop sizzle oven
bread smoke ash ember lava volcano earthquake quake avalanche rock boulder pebble cliff
shore beach island jungle monkey parrot seagull gull whale sailor captain guard king queen
priest monk child children woman man men women male female wordless group few many single
one two several mill tower sky
`
		.trim()
		.split(/\s+/)
);

export const SOUND_MOODS = ['none', 'calm', 'tension', 'battle', 'joy', 'dread'] as const;
export type SoundMood = (typeof SOUND_MOODS)[number];

const MOOD_PHRASE: Record<SoundMood, string> = {
	none: '',
	calm: 'calm mood',
	tension: 'tense mood',
	battle: 'fierce mood',
	joy: 'cheerful mood',
	dread: 'ominous mood'
};

const TEMPLATE_WORDS = new Set(
	['ambient sound of steady continuous effect single wordless', ...Object.values(MOOD_PHRASE)]
		.join(' ')
		.split(/\s+/)
);

/** A word list with more than this says nothing more. */
export const MAX_SOUND_WORDS = 8;

/** The words of an answer that are in the list, once each, and those that are not. */
export function acceptWords(words: readonly string[]): { accepted: string[]; refused: string[] } {
	const accepted = new Set<string>();
	const refused: string[] = [];
	for (const raw of words) {
		const word = raw.trim().toLowerCase();
		if (SOUND_WORDS.has(word)) accepted.add(word);
		else refused.push(word);
	}
	return { accepted: [...accepted].slice(0, MAX_SOUND_WORDS), refused };
}

/** The generator's prompt, in English, from accepted words. Words outside the list are left
 * out here too, so no caller can put one in. */
export function composeSoundPrompt(
	words: readonly string[],
	mood: SoundMood,
	loop: boolean
): string {
	const list = acceptWords(words).accepted.join(', ');
	return [
		`${loop ? 'Ambient sound' : 'Single sound effect'} of ${list}`,
		MOOD_PHRASE[mood],
		loop ? 'steady, continuous, wordless' : 'wordless'
	]
		.filter(Boolean)
		.join(', ');
}

/** True for a prompt made of nothing but the list and the templates: what the generator is
 * given is checked where it is given. */
export function isComposedPrompt(prompt: string): boolean {
	return (
		prompt.length <= 400 &&
		/^[A-Za-z][a-z ,]*$/.test(prompt) &&
		prompt
			.toLowerCase()
			.split(/[ ,]+/)
			.every((word) => word === '' || SOUND_WORDS.has(word) || TEMPLATE_WORDS.has(word))
	);
}

const GAP = '…';

/** The text with every one of `names` replaced by a gap, before any model reads it. */
export function maskNames(text: string, names: readonly string[]): string {
	const patterns = [...new Set(names.map((name) => name.trim()).filter(Boolean))]
		.sort((a, b) => b.length - a.length)
		.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]"));
	if (patterns.length === 0) return text;
	const named = new RegExp(`(?<![\\p{L}\\p{N}])(?:${patterns.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
	return text.replace(named, GAP);
}
