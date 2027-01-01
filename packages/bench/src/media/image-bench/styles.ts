/**
 * The curated styles proposed to Lorenzo (LOR-2270): seven, far apart from one another, and one
 * measured and left out. `words` is what a model is told; `slug` is the `image_style` preset it
 * would replace or add. None of them is written to the database here.
 */
export interface Style {
	slug: string;
	it: string;
	en: string;
	words: string;
	/** Why it is not proposed, for a style that was measured and failed. */
	dropped?: string;
}

/** Every style ends with this: the samples in the product today carry invented lettering. */
const CLEAN = 'no lettering, no signature, no watermark, no frame or border';

const style = (slug: string, it: string, en: string, words: string): Style => ({
	slug,
	it,
	en,
	words: `${words}, ${CLEAN}`
});

export const STYLES: readonly Style[] = [
	style(
		'ink-wash',
		'Inchiostro e acquerello',
		'Ink and watercolour',
		'ink and watercolour illustration, loose expressive pen line, soft washes bleeding into warm cream paper, muted earth palette'
	),
	style(
		'woodcut',
		'Xilografia',
		'Woodcut',
		'black ink woodcut print on off-white paper, bold carved lines, parallel hatching for shade, no grey gradients, strictly monochrome'
	),
	style(
		'painterly-fantasy',
		'Pittura a olio',
		'Oil painting',
		'classical fantasy oil painting, thick visible brushstrokes, warm chiaroscuro light, deep rich colour, canvas texture'
	),
	style(
		'graphic-novel',
		'Fumetto',
		'Graphic novel',
		'graphic novel art, clean black outlines of even weight, flat cel colours with one hard shadow tone, ligne claire'
	),
	{
		...style(
			'stained-glass',
			'Vetrata',
			'Stained glass',
			'the whole picture is itself a stained glass window: every figure, object and background is built of flat jewel-coloured glass pieces outlined by thick black lead cames, no painted realism, light shining through'
		),
		dropped: 'no finalist held it: figures and objects come out painted, in front of stained glass'
	},
	style(
		'cinematic-photo',
		'Fotografia cinematografica',
		'Cinematic photograph',
		'cinematic film photograph, natural skin and material texture, shallow depth of field, soft overcast light, muted colour grade'
	),
	style(
		'storybook-gouache',
		'Tempera da libro illustrato',
		'Storybook gouache',
		'flat opaque gouache picture-book illustration, simple rounded shapes, matte colour blocks, soft paper grain, bright friendly palette'
	),
	style(
		'low-poly-diorama',
		'Diorama low-poly',
		'Low-poly diorama',
		'low-poly 3D diorama render, faceted geometric shapes, flat shading, soft studio light, miniature tabletop model'
	)
];

export function styleOf(slug: string): Style {
	const found = STYLES.find((s) => s.slug === slug);
	if (!found) throw new Error(`no style "${slug}"`);
	return found;
}

/** What the reference pictures of a style show. None of them shows a subject the bench draws, so
 * a model given them cannot copy its answer. `anchor` is the one the judges compare against and
 * no model is ever given. */
export const REFERENCE_SUBJECTS = {
	anchor: 'a young blacksmith hammering a blade at an anvil, seen from the side',
	1: 'an old fisherman mending a net on a quay',
	2: 'a mountain village under a heavy sky, wide view',
	3: 'a still life of a lantern, a clay jug and a loaf of bread on a table'
} as const;

export type ReferenceId = keyof typeof REFERENCE_SUBJECTS;
