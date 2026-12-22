/**
 * The Loremaster's face (decision RD5), "il legame": two entries and the line between them,
 * which together make a face. The line follows RD3's legend: solid when it rests or has
 * finished, dashed while it proposes, dotted while it reads.
 *
 * The geometry only, shared by apps/web and apps/landing so both draw the same picture, and
 * MIT like the rest of this package. Colours and motion belong to the component that draws.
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

interface Expression {
	line: 'solid' | 'dash' | 'dots';
	/** How far the line bends: a smile down, a frown when negative. */
	bow: number;
	look?: [number, number];
	lift?: number;
	eyes?: 'happy' | 'closed' | 'wink';
}

const EXPRESSIONS: Record<FaceState, Expression> = {
	idle: { line: 'solid', bow: 34 },
	listening: { line: 'solid', bow: 22, look: [-4, 4] },
	reading: { line: 'dots', bow: 26, look: [3, 3] },
	drafting: { line: 'dash', bow: 30, look: [4, 4] },
	waiting: { line: 'dash', bow: 34, look: [2, -4], lift: 9 },
	done: { line: 'solid', bow: 48, eyes: 'happy' },
	sorry: { line: 'solid', bow: -16, look: [0, 5] },
	asleep: { line: 'solid', bow: 5, eyes: 'closed' },
	table: { line: 'solid', bow: 36, eyes: 'wink', look: [3, 0] }
};

export const EYE_RADIUS = 20;
export const PUPIL_RADIUS = 8.2;
/** The stroke of a shut or smiling eye. */
export const LID_WIDTH = 5.4;

export interface FaceEye {
	x: number;
	y: number;
	/** The stroke that draws a shut or smiling eye, or null for an open one. */
	lid: string | null;
	/** Where an open eye looks. */
	pupil: { x: number; y: number };
}

export interface FaceDrawing {
	viewBox: string;
	width: number;
	height: number;
	/** The width of the line between the two eyes. */
	strokeWidth: number;
	line: string;
	/** Dash and gap of the line, or null when it is solid. */
	dash: [number, number] | null;
	eyes: [FaceEye, FaceEye];
}

/** The face in `state`, `size` pixels wide. Under 40px it takes a heavier line. */
export function drawFace(state: FaceState, size: number): FaceDrawing {
	const shape = EXPRESSIONS[state];
	const small = size < 40;
	const strokeWidth = !small ? 11 : size < 30 ? 15 : 13;
	const lift = shape.lift ?? 0;
	const [lookX, lookY] = shape.look ?? [0, 0];
	const bend = 74 + shape.bow * 1.35;

	const eye = (x: number, y: number, kind: 'open' | 'happy' | 'closed'): FaceEye => {
		const [ends, middle] = kind === 'closed' ? [y - 1, y + 9] : [y + 3, y - 11];
		return {
			x,
			y,
			lid: kind === 'open' ? null : `M${x - 9} ${ends}Q${x} ${middle} ${x + 9} ${ends}`,
			pupil: { x: x + lookX, y: y + lookY }
		};
	};

	return {
		viewBox: small ? '8 12 112 112' : '4 12 120 108',
		width: size,
		height: small ? size : Math.round(size * 0.9),
		strokeWidth,
		line: `M33 60C33 ${bend} 95 ${bend} 95 ${60 - lift}`,
		// Dash and gap grow with the stroke, so round caps never close the gaps into a solid line.
		dash:
			shape.line === 'dash'
				? [strokeWidth * 0.6, strokeWidth * 1.8]
				: shape.line === 'dots'
					? [0.1, strokeWidth * 1.6]
					: null,
		eyes: [
			eye(33, 46, shape.eyes === 'wink' ? 'open' : (shape.eyes ?? 'open')),
			eye(95, 46 - lift, shape.eyes === 'wink' ? 'closed' : (shape.eyes ?? 'open'))
		]
	};
}
