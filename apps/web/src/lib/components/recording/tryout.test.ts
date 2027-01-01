/** LOR-2284: the microphone the sheet tries is let go with the sheet, whenever the browser answers. */
import { describe, expect, it } from 'vitest';
import type { Input } from './capture.ts';
import { Tryout } from './tryout.svelte.ts';

function asked() {
	const answers: ((input: Input) => void)[] = [];
	const stopped: string[] = [];
	const input = (label: string): Input => ({
		label,
		deviceId: label,
		onEnded: () => {},
		onMuted: () => {},
		enable: () => {},
		stop: () => stopped.push(label)
	});
	const ask = () => {
		const answer = Promise.withResolvers<Input>();
		answers.push(answer.resolve);
		return answer.promise;
	};
	const tryout = new Tryout({ microphone: ask, callSound: ask, meter: () => () => {} });
	return { tryout, stopped, answer: (at: number, label: string) => answers[at]!(input(label)) };
}

describe('the sheet’s inputs', () => {
	it('lets go of a microphone the browser hands over after the sheet closed', async () => {
		const t = asked();
		const mic = t.tryout.listen(null, 'room');
		const call = t.tryout.share();
		t.tryout.close();
		t.answer(0, 'mic');
		t.answer(1, 'call');
		await Promise.all([mic, call]);
		expect(t.stopped).toEqual(['mic', 'call']);
		expect(t.tryout.mic).toBeNull();
	});

	it('keeps only the microphone chosen last', async () => {
		const t = asked();
		const first = t.tryout.listen(null, 'room');
		const second = t.tryout.listen('usb', 'room');
		t.answer(1, 'usb');
		t.answer(0, 'built in');
		await Promise.all([first, second]);
		expect(t.tryout.mic?.label).toBe('usb');
		expect(t.stopped).toEqual(['built in']);
	});

	it('hands the inputs over without stopping them', async () => {
		const t = asked();
		const mic = t.tryout.listen(null, 'room');
		t.answer(0, 'mic');
		await mic;
		expect(t.tryout.hand().mic?.label).toBe('mic');
		t.tryout.close();
		expect(t.stopped).toEqual([]);
	});
});
