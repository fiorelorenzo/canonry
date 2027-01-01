/**
 * What the judges' answers add up to (LOR-2270). Two judges of two makers, neither of which made
 * an arm, answer the same fixed questions without being told which model drew the picture.
 */
import { z } from 'zod';

const grade = z.number().int().min(0).max(4);

const flaws = {
	anatomy: z.boolean().describe('broken hands, faces or limbs, or an object that cannot be'),
	lettering: z
		.boolean()
		.describe(
			'words, letters or invented letters on signs, walls, objects or as captions. The faint scribble on the pages of an open book does not count'
		),
	signature: z.boolean().describe('a signature, monogram, stamp or watermark'),
	border: z.boolean().describe('a frame, border or blank band around the picture')
};

export const pictureSchema = z.object({
	style: grade.describe(
		'is picture 2 drawn in the same style as picture 1: medium, line, palette, surface. The subjects differ on purpose. 4 the same hand, 0 unrelated'
	),
	text: grade.describe('how much of the description picture 2 shows. 4 all of it, 0 none'),
	...flaws
});

export const retouchSchema = z.object({
	people: grade.describe(
		'is every person in picture 2 the same individual as in picture 1, face above all. 4 unmistakably the same, 0 somebody else. 4 when there is nobody in either'
	),
	style: grade.describe('is picture 2 drawn in the same style and palette as picture 1'),
	change: grade.describe('was the asked change made. 4 fully and well, 0 not at all'),
	untouched: grade.describe(
		'apart from what the asked change needs, is everything as it was: pose, clothes, objects, framing, background. 4 nothing else changed, 0 a different picture'
	),
	...flaws
});

export const coherenceSchema = z.object({
	oneHand: grade.describe(
		'do the pictures side by side look made by one illustrator for one book, in one technique and palette, although their subjects differ. 4 certainly, 0 certainly not'
	)
});

export type PictureVerdict = z.infer<typeof pictureSchema>;
export type RetouchVerdict = z.infer<typeof retouchSchema>;
export type CoherenceVerdict = z.infer<typeof coherenceSchema>;

export const FLAW_KEYS = ['anatomy', 'lettering', 'signature', 'border'] as const;

/** A grade of 3 or more is a yes. */
export const PASS = 3;

export function mean(values: readonly number[]): number | null {
	return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}

export function median(values: readonly number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** A flaw counts when both judges see it: one alone is as often a misreading. */
export function confirmedFlaw(verdicts: readonly (PictureVerdict | RetouchVerdict)[]): boolean {
	return FLAW_KEYS.some((key) => verdicts.length > 0 && verdicts.every((v) => v[key]));
}

/** A picture to keep: both judges say the style and the text hold, and no confirmed flaw. */
export function pictureUsable(verdicts: readonly PictureVerdict[]): boolean {
	return (
		verdicts.length > 0 &&
		verdicts.every((v) => v.style >= PASS && v.text >= PASS) &&
		!confirmedFlaw(verdicts)
	);
}

/** A retouch to keep: both judges say the same people, the same style, the change made and
 * nothing else, and no confirmed flaw. */
export function retouchUsable(verdicts: readonly RetouchVerdict[]): boolean {
	return (
		verdicts.length > 0 &&
		verdicts.every(
			(v) => v.people >= PASS && v.style >= PASS && v.change >= PASS && v.untouched >= PASS
		) &&
		!confirmedFlaw(verdicts)
	);
}

export interface Agreement {
	n: number;
	/** Share of items both judged the same. */
	exact: number;
	/** Share within one grade; the same as `exact` for yes/no. */
	close: number;
	/** Cohen's kappa of the pass/fail reading; null when either judge never varies. */
	kappa: number | null;
}

export function agreement(
	pairs: readonly (readonly [number | boolean, number | boolean])[]
): Agreement {
	const n = pairs.length;
	if (n === 0) return { n: 0, exact: 0, close: 0, kappa: null };
	let exact = 0;
	let close = 0;
	let both = 0;
	let first = 0;
	let second = 0;
	for (const [a, b] of pairs) {
		if (a === b) exact++;
		if (a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1))
			close++;
		const pa = typeof a === 'number' ? a >= PASS : a;
		const pb = typeof b === 'number' ? b >= PASS : b;
		if (pa === pb) both++;
		if (pa) first++;
		if (pb) second++;
	}
	const observed = both / n;
	const chance = (first / n) * (second / n) + (1 - first / n) * (1 - second / n);
	return {
		n,
		exact: exact / n,
		close: close / n,
		kappa: chance >= 1 ? null : (observed - chance) / (1 - chance)
	};
}
