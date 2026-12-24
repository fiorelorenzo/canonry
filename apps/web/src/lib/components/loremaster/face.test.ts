import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import LoremasterFace from './LoremasterFace.svelte';
import {
	drawFace,
	FACE_STATES,
	type FaceDrawing,
	type FaceState
} from '@canonry/tokens/loremaster-face';
import { askSignals, faceStateOf, holdFace, MIN_HOLD_MS, presenceOf } from './face.ts';
import { pageSignals } from './page-signals.ts';

const turn = { asking: false, answer: '', failure: null, proposalFailures: [] };

describe('faceStateOf', () => {
	it('follows one Ask turn: reading, drafting, then what waits', () => {
		const at = (t: typeof turn, pending = 0) => faceStateOf({ ...askSignals(t), pending });
		expect(at({ ...turn, asking: true })).toBe('reading');
		expect(at({ ...turn, asking: true, answer: 'The Watch' })).toBe('drafting');
		expect(at({ ...turn, answer: 'The Watch.' })).toBe('idle');
		expect(at({ ...turn, answer: 'The Watch.' }, 2)).toBe('waiting');
	});

	it('is sorry after a turn that errored', () => {
		expect(
			faceStateOf({ ...askSignals({ ...turn, failure: { reason: 'failed' } }), pending: 3 })
		).toBe('sorry');
	});

	it('is not sorry over an answer that arrived, whatever draft it lost', () => {
		const lost = { ...turn, answer: 'The Watch.', proposalFailures: [{}] };
		expect(faceStateOf(askSignals(lost))).toBe('idle');
	});

	it('lets an accept and the GM typing come before an older failure', () => {
		expect(faceStateOf({ failed: true, accepted: true })).toBe('done');
		expect(faceStateOf({ failed: true, listening: true })).toBe('listening');
	});

	it('sleeps with generation off, whatever else is true', () => {
		const busy = { work: 'drafting', table: true, accepted: true, pending: 4 } as const;
		expect(faceStateOf({ ...busy, aiOff: true })).toBe('asleep');
	});

	it('wears the table face at the table', () => {
		expect(faceStateOf({ table: true, pending: 4 })).toBe('table');
	});

	it('says which thing it is reading', () => {
		const t = messages('en').loremaster;
		expect(presenceOf({ savePlan: true, pending: 1 }, t)).toEqual({
			face: 'reading',
			sentence: t.readingSave
		});
		expect(presenceOf({ work: 'reading' }, t).sentence).toBe(t.reading);
	});

	// LOR-1725: one count per screen, and the navigation and the pages keep it.
	it('says that something waits without the number, one or several, in both languages', () => {
		for (const locale of ['en', 'it'] as const) {
			const t = messages(locale).loremaster;
			const one = presenceOf({ pending: 1 }, t).sentence;
			const many = presenceOf({ pending: 7 }, t).sentence;
			expect(many).not.toMatch(/\d/);
			expect(many).not.toBe(one);
		}
	});
});

describe('pageSignals', () => {
	const data = {
		universeSlug: 'a',
		loremaster: { aiEnabled: true, savePlanRunning: true },
		navCounts: { proposals: 1 }
	};

	it('takes the counts read since the page loaded over the loaded ones', () => {
		expect(pageSignals(data, { universeSlug: 'a', savePlanRunning: false, pending: 5 })).toEqual({
			aiOff: false,
			savePlan: false,
			pending: 5
		});
		expect(pageSignals(data, null)).toEqual({ aiOff: false, savePlan: true, pending: 1 });
	});

	it('takes no counts read for another universe', () => {
		expect(pageSignals(data, { universeSlug: 'b', savePlanRunning: false, pending: 5 })).toEqual({
			aiOff: false,
			savePlan: true,
			pending: 1
		});
	});

	it('calls AI off only when the world says so', () => {
		expect(pageSignals({}, null).aiOff).toBe(false);
		expect(
			pageSignals({ loremaster: { aiEnabled: false, savePlanRunning: false } }, null).aiOff
		).toBe(true);
	});
});

describe('holdFace', () => {
	const held = { value: { face: 'reading' as FaceState, sentence: 'a' }, since: 1000 };

	it('keeps a face until it has had its minimum time, and says when to ask again', () => {
		const next = { face: 'drafting' as FaceState, sentence: 'b' };
		expect(holdFace(held, next, 1100)).toEqual({ held, retryIn: MIN_HOLD_MS - 100 });
		expect(holdFace(held, next, 1000 + MIN_HOLD_MS)).toEqual({
			held: { value: next, since: 1000 + MIN_HOLD_MS },
			retryIn: null
		});
	});

	it('updates the sentence of the same face at once without restarting its time', () => {
		const next = { face: 'reading' as FaceState, sentence: 'b' };
		expect(holdFace(held, next, 1001)).toEqual({
			held: { value: next, since: 1000 },
			retryIn: null
		});
	});
});

describe('LoremasterFace', () => {
	const draw = (face: FaceState, size: number) =>
		render(LoremasterFace, { props: { face, size, sentence: `is ${face}` } }).body;

	it('hides the drawing and says the state beside it, in both cuts', () => {
		for (const face of FACE_STATES) {
			for (const size of [28, 96]) {
				const body = draw(face, size);
				expect(body).toContain('aria-hidden="true"');
				expect(body).toContain(`is ${face}`);
			}
		}
	});

	it('takes the small cut under 40px: fewer parts and a heavier chain', () => {
		const paths = (size: number) => draw('idle', size).match(/<path /g)!.length;
		const chain = (size: number) =>
			draw('idle', size).match(/k-chain[^>]*stroke-width="(\d+)"/)![1];
		expect([chain(40), chain(39)]).toEqual(['5', '8']);
		expect(paths(39)).toBeLessThan(paths(40));
	});

	it('draws the chain by its legend: solid at rest, dashed proposing, dotted reading', () => {
		expect(draw('idle', 96)).not.toContain('stroke-dasharray');
		expect(draw('drafting', 96)).toContain('stroke-dasharray="5.5 11"');
		expect(draw('reading', 96)).toContain('stroke-dasharray="0.1 9.5"');
	});

	it.each([22, 96])('draws every state differently at %ipx', (size) => {
		const drawings = FACE_STATES.map((face) =>
			draw(face, size).replace(/^[\s\S]*?<g class="k-bob[^>]*>|<\/svg>[\s\S]*$/g, '')
		);
		expect(new Set(drawings).size).toBe(FACE_STATES.length);
	});

	it('tells the states with the same chain and eyes apart by a pixel or more at 22px', () => {
		const px = 22 / 128;
		const told = (a: FaceState, b: FaceState) => {
			const [one, other] = [drawFace(a, 22), drawFace(b, 22)];
			const lean = (d: FaceDrawing) => Number(d.lean?.match(/-?[\d.]+/)?.[0] ?? 0);
			const low = (d: FaceDrawing) => Number(d.chain.d.match(/C\S+ (\S+)/)![1]);
			// The brim is about 85 units above the point the head leans on.
			const leaning = Math.abs(lean(one) - lean(other)) * (Math.PI / 180) * 85 * px;
			const hanging = Math.abs(low(one) - low(other)) * 0.75 * px;
			return Math.max(leaning, hanging);
		};
		const same = FACE_STATES.flatMap((a, i) =>
			FACE_STATES.slice(i + 1)
				.filter((b) => {
					const kind = (state: FaceState) => {
						const { dash, eyes } = drawFace(state, 22);
						return JSON.stringify([dash, eyes.map((eye) => eye.open)]);
					};
					return kind(a) === kind(b);
				})
				.map((b): [FaceState, FaceState] => [a, b])
		);
		expect(same).toContainEqual(['drafting', 'waiting']);
		for (const [a, b] of same) expect(told(a, b), `${a} and ${b}`).toBeGreaterThanOrEqual(1);
	});

	it('paints no amber while asleep', () => {
		expect(draw('asleep', 96)).not.toMatch(/--sage-(amber|band)/);
		expect(draw('idle', 96)).toContain('--sage-amber');
	});
});
