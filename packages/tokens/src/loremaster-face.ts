/**
 * The Loremaster's face (decision RD5): an old sage with a hat and round spectacles. The
 * chain that hangs between his two lenses is the line of RD3's legend: solid when he rests
 * or has finished, dashed while he proposes, dotted while he reads.
 *
 * The geometry only, shared by apps/web and apps/landing so both draw the same picture, and
 * MIT like the rest of this package. A shape names its paint by role and `facePaint` turns
 * the role into a token; motion belongs to the component that draws.
 */

export const FACE_STATES = [
	'idle',
	'listening',
	'reading',
	'drafting',
	'waiting',
	'done',
	'sorry',
	'asleep',
	'table'
] as const;

export type FaceState = (typeof FACE_STATES)[number];

export type FacePaint =
	'outline' | 'amber' | 'band' | 'beard' | 'fold' | 'skin' | 'nose' | 'blush' | 'lens';

export interface FaceShape {
	d: string;
	fill?: FacePaint;
	stroke?: FacePaint;
	width?: number;
	/** An SVG `transform`. */
	turn?: string;
}

export interface FaceEye {
	x: number;
	y: number;
	/** An open eye can look around; a shut or smiling one is a single stroke. */
	open: boolean;
	shapes: FaceShape[];
}

export interface FaceDrawing {
	viewBox: string;
	width: number;
	height: number;
	/** The whole head leans, as an SVG `transform`. */
	lean: string | undefined;
	/** Drawn in this order: what is behind the eyes, the eyes, the chain, what covers them. */
	under: FaceShape[];
	eyes: [FaceEye, FaceEye];
	chain: FaceShape & { width: number };
	/** Dash and gap of the chain, or null when it is solid. */
	dash: [number, number] | null;
	over: FaceShape[];
}

interface Expression {
	chain: 'solid' | 'dash' | 'dots';
	/** How far the chain hangs from where it rests: lower when he is glad. */
	hang?: number;
	look?: [number, number];
	eyes?: 'happy' | 'closed' | 'wink';
	/** How far the eyebrows rise (negative) and how much their inner ends drop. */
	brows?: [number, number];
	/** The right eyebrow rises on its own: he is asking. */
	asks?: boolean;
	mouth?: 'open' | 'round' | 'sad';
	/** Degrees the head leans. */
	lean?: number;
	/** The hat has slumped and its tip hangs beside the face. */
	slumped?: boolean;
}

const EXPRESSIONS: Record<FaceState, Expression> = {
	idle: { chain: 'solid' },
	listening: { chain: 'solid', hang: -4.5, look: [-3.5, 2.5], brows: [-2.5, 0], lean: -5 },
	reading: { chain: 'dots', hang: -2, look: [0, 4], brows: [1, 0] },
	drafting: { chain: 'dash', look: [3.5, 3], brows: [0, 4], mouth: 'round' },
	waiting: { chain: 'dash', hang: 1, look: [1, -3.5], brows: [-4, -8], asks: true, lean: 4 },
	done: { chain: 'solid', hang: 6.5, eyes: 'happy', brows: [-4, -4], mouth: 'open' },
	sorry: { chain: 'solid', hang: -23.5, look: [0, 3.5], brows: [0, -17], mouth: 'sad' },
	asleep: { chain: 'solid', hang: -11.5, eyes: 'closed', brows: [3, 0], lean: 5, slumped: true },
	table: { chain: 'solid', hang: 3.5, look: [2, 0], eyes: 'wink', brows: [-3, 0], mouth: 'open' }
};

/** Below this width the face takes the small cut: fewer parts, heavier lines. */
const SMALL_BELOW = 40;
/** The small cut has no eyebrows and no mouth, so the look and the lean say it louder. */
const SMALL_LOOK = 1.5;
const SMALL_LEAN = 2;

/** The outline and the fills under it, by cut. */
const HAT = {
	up: 'M30 45C35 27 43 7 63 0C82 -6 104 0 113 15C115 20 113 23 109 22C100 17 92 18 87 23C93 30 97 38 98 45C78 37 50 37 30 45Z',
	slumped: 'M30 45C32 28 42 16 58 13C76 10 92 20 98 45C78 37 50 37 30 45Z',
	tip: 'M62 12.5C88 8 112 26 116 52C118 64 116 72 111 76C106 72 105 64 101 54C96 42 86 32 72 30',
	brim: 'M7 52C27 35 101 35 121 52C118 59 104 54 96 53C78 48 50 48 32 53C24 54 10 59 7 52Z',
	band: 'M31.5 41C51 32 77 32 96.6 41L98 46C78 37 50 37 30 46Z'
};
const BEARD = {
	large:
		'M24 56C15 76 14 96 24 110C28 108 30 107 32 105C32 116 40 125 49 128C50 125 51 123 52 121C55 128 61 134 72 138C70 133 71 128 74 123C76 125 77 126 78 128C88 125 96 116 96 105C98 107 100 108 104 110C114 96 113 76 104 56Z',
	small:
		'M22 56C16 84 24 108 44 120C52 125 58 126 64 134C70 126 76 125 84 120C104 108 112 84 106 56Z'
};
const FACE = 'M31 50C31 74 44 84 64 84C84 84 97 74 97 50Z';
const MOUSTACHE =
	'M64 82C57 74 43 75 31 87C36 91 44 92 51 91C57 90 61 88 64 86C67 88 71 90 77 91C84 92 92 91 97 87C85 75 71 74 64 82Z';
const NOSE =
	'M55.5 75C55.5 69 59 66 64 66C69 66 72.5 69 72.5 75C72.5 81 68.5 83 64 83C59.5 83 55.5 81 55.5 75Z';

const circle = (x: number, y: number, r: number) =>
	`M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

const inked = (d: string, fill: FacePaint, width: number): FaceShape => ({
	d,
	fill,
	stroke: 'outline',
	width
});

function mouth(kind: Expression['mouth']): FaceShape[] {
	if (kind === 'open') return [{ d: 'M56 87C58 97 70 97 72 87Z', fill: 'outline' }];
	if (kind === 'round') return [{ d: circle(64, 91, 3.2), fill: 'outline' }];
	if (kind === 'sad') return [{ d: 'M58 94Q64 89 70 94', stroke: 'outline', width: 3 }];
	return [];
}

/** The small cut has no mouth to say he is sorry, so his lids drop outwards instead. */
function droopingLid(x: number, y: number, out: 1 | -1): FaceShape {
	const sweep = out === 1 ? 1 : 0;
	return inked(
		`M${x - out * 9} ${y - 11.7}A14.75 14.75 0 0 ${sweep} ${x + out * 14.7} ${y}Z`,
		'skin',
		4
	);
}

function eyebrow(x: number, y: number, angle: number): FaceShape[] {
	const d = `M${x - 8.5} ${y + 1}Q${x} ${y - 6} ${x + 8.5} ${y + 1}`;
	const turn = `rotate(${angle} ${x} ${y})`;
	return [
		{ d, stroke: 'outline', width: 9.6, turn },
		{ d, stroke: 'beard', width: 4.6, turn }
	];
}

/** The face in `state`, `size` pixels wide. Under 40px it takes the small cut. */
export function drawFace(state: FaceState, size: number): FaceDrawing {
	const shape = EXPRESSIONS[state];
	const small = size < SMALL_BELOW;
	const line = small ? 5 : 3.2;
	const thin = 2.4;
	const [lookX, lookY] = (shape.look ?? [0, 0]).map((by) => by * (small ? SMALL_LOOK : 1));
	const [rise, drop] = shape.brows ?? [0, 0];
	const lens = small
		? { x: [44, 84], y: 64, r: 18, frame: 6.5, pupil: 7.6, lid: 9.5, lidWidth: 5.6 }
		: { x: [47, 81], y: 63, r: 14.5, frame: 4.2, pupil: 6, lid: 7.6, lidWidth: 3.8 };
	const [left, right] = lens.x;

	const eye = (x: number, kind: 'open' | 'happy' | 'closed'): FaceEye => {
		const { y, lid: r } = lens;
		if (kind !== 'open') {
			const [ends, middle] =
				kind === 'happy' ? [y + r * 0.45, y - r * 1.05] : [y - r * 0.1, y + r * 0.95];
			const d = `M${x - r} ${ends}Q${x} ${middle} ${x + r} ${ends}`;
			return { x, y, open: false, shapes: [{ d, stroke: 'outline', width: lens.lidWidth }] };
		}
		const shapes: FaceShape[] = [{ d: circle(x + lookX, y + lookY, lens.pupil), fill: 'outline' }];
		if (!small) shapes.push({ d: circle(x + lookX + 2, y + lookY - 2.2, 1.9), fill: 'lens' });
		return { x, y, open: true, shapes };
	};

	const under: FaceShape[] = [
		inked(small ? BEARD.small : BEARD.large, 'beard', line),
		small ? { d: FACE, fill: 'skin' } : inked(FACE, 'skin', thin)
	];
	if (!small) {
		under.push(
			{
				d: 'M37 92C37 100 39 107 43 112M91 92C91 100 89 107 85 112M64 118C63 122 64 126 66 129',
				stroke: 'fold',
				width: 2.6
			},
			{ d: circle(37.5, 77, 4.2) + circle(90.5, 77, 4.2), fill: 'blush' },
			...mouth(shape.mouth),
			inked(MOUSTACHE, 'beard', thin),
			inked(NOSE, 'nose', thin)
		);
	}
	for (const x of lens.x) {
		const d = circle(x, lens.y, lens.r);
		if (!small) under.push({ d, stroke: 'outline', width: lens.frame + 3.4 });
		under.push({ d, fill: 'lens', stroke: 'amber', width: lens.frame });
	}
	under.push({
		d: `M${left + lens.r} ${lens.y - 2}Q64 ${lens.y - 7} ${right - lens.r} ${lens.y - 2}`,
		stroke: 'amber',
		width: lens.frame
	});

	if (small && shape.mouth === 'sad')
		under.push(droopingLid(left, lens.y, -1), droopingLid(right, lens.y, 1));

	const over: FaceShape[] = [
		inked(shape.slumped ? HAT.slumped : HAT.up, 'amber', line),
		...(small ? [] : [inked(HAT.band, 'band', 2.2)]),
		inked(HAT.brim, 'amber', line)
	];
	if (shape.slumped) over.push(inked(HAT.tip, 'amber', line));
	if (!small) {
		if (!shape.slumped) over.push({ d: 'M66 9C73 6 82 6 89 9', stroke: 'band', width: 2.6 });
		over.push(
			...eyebrow(46, 51 + rise, drop),
			...eyebrow(82, 51 + rise - (shape.asks ? 4 : 0), -drop)
		);
	}

	const [from, to, top] = small ? [30, 98, 80] : [33.5, 94.5, 71];
	const sorry = small && shape.mouth === 'sad' ? -14 : 0; // a flat chain, not a smile
	const hang = (small ? 124 : 131) + (shape.hang ?? 0) + sorry;
	const width = small ? 8 : 5;

	return {
		viewBox: '0 -8 128 148',
		width: size,
		height: Math.round((size * 148) / 128),
		lean: shape.lean ? `rotate(${shape.lean * (small ? SMALL_LEAN : 1)} 64 110)` : undefined,
		under,
		eyes: [
			eye(left, shape.eyes === 'wink' ? 'open' : (shape.eyes ?? 'open')),
			eye(right, shape.eyes === 'wink' ? 'closed' : (shape.eyes ?? 'open'))
		],
		chain: {
			d: `M${from} ${top}C${from - 2} ${hang} ${to + 2} ${hang} ${to} ${top}`,
			stroke: 'amber',
			width
		},
		// Dash and gap grow with the stroke, so round caps never close the gaps into a solid line.
		dash:
			shape.chain === 'dash'
				? [width * 1.1, width * 2.2]
				: shape.chain === 'dots'
					? [0.1, width * 1.9]
					: null,
		over
	};
}

/** The token a paint resolves to. Asleep he loses the amber, because generation is off. */
export function facePaint(paint: FacePaint | undefined, state: FaceState): string {
	if (!paint) return 'none';
	const asleep = state === 'asleep' && (paint === 'amber' || paint === 'band');
	return `var(--sage-${asleep ? 'asleep-' : ''}${paint})`;
}
