import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import LoremasterFace from './LoremasterFace.svelte';
import { FACE_STATES, type FaceState } from '@canonry/tokens/loremaster-face';
import { INTRO_SPEED, LEAVE_MS } from '@canonry/tokens/loremaster-stage';
import { ACCEPT_MS, askSignals, faceStateOf, holdFace, MIN_HOLD_MS, presenceOf } from './face.ts';
import { pageSignals } from './page-signals.ts';

const turn = { asking: false, sourcesSeen: false, answer: '', failure: null, proposalFailures: [] };

describe('faceStateOf', () => {
	it('follows one Ask turn: searching, thinking, drafting, then what waits', () => {
		const at = (t: typeof turn, pending = 0) => faceStateOf({ ...askSignals(t), pending });
		expect(at({ ...turn, asking: true })).toBe('searching');
		expect(at({ ...turn, asking: true, sourcesSeen: true })).toBe('thinking');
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
		expect(
			pageSignals(data, { universeSlug: 'a', savePlanRunning: false, pending: 5, importSign: null })
		).toEqual({
			aiOff: false,
			savePlan: false,
			pending: 5
		});
		expect(pageSignals(data, null)).toEqual({ aiOff: false, savePlan: true, pending: 1 });
	});

	it('takes no counts read for another universe', () => {
		expect(
			pageSignals(data, { universeSlug: 'b', savePlanRunning: false, pending: 5, importSign: null })
		).toEqual({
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

	it('renders the figure on the server, hidden from readers, with the state said beside it', () => {
		for (const face of FACE_STATES) {
			const body = draw(face, 40);
			expect(body).toContain(`data-face="${face}"`);
			expect(body).toContain('aria-hidden="true"');
			expect(body).toContain(`is ${face}`);
		}
	});

	// No layout shift on hydration: the box is there before the drawing moves.
	it('keeps the figure in a box of its own size', () => {
		expect(draw('idle', 40)).toContain('width: 40px; height: 46px;');
		expect(draw('idle', 120)).toContain('width: 120px; height: 116px;');
	});
});

describe('how long "accepted" shows', () => {
	it('covers the way there and the whole of the accept as it is drawn', () => {
		const art = fileURLToPath(
			new URL('../../../../../../packages/tokens/art/small/done.json', import.meta.url)
		);
		const { intro } = JSON.parse(readFileSync(art, 'utf8')) as { intro: [number, number][] };
		const clip = intro.reduce((sum, [, ms]) => sum + ms, 0);
		expect(ACCEPT_MS).toBeGreaterThan(LEAVE_MS + clip / INTRO_SPEED);
	});
});
