/** LOR-2287: the mark of a running session says when its recording is in trouble. */
import { render } from 'svelte/server';
import { afterEach, describe, expect, it } from 'vitest';
import { recorder } from '#lib/components/recording/recording.svelte.ts';
import RunningMark from './RunningMark.svelte';

const mark = () =>
	render(RunningMark, {
		props: { since: new Date().toISOString(), slug: 'valdoria', locale: 'it' }
	}).body;
const announced = (body: string) =>
	/role="status"[^>]*>(?:<!--[^>]*-->)*([^<]*)/.exec(body)?.[1]?.trim();

describe('the mark of a running session', () => {
	afterEach(() => {
		recorder.world = null;
		recorder.state = 'off';
		recorder.trouble = null;
	});

	it('announces nothing while all is well', () => {
		expect(announced(mark())).toBe('');
	});

	it.each([
		['silent', 'Nessun suono'],
		['muted', 'Microfono occupato'],
		['unplugged', 'Microfono scollegato'],
		['permission', 'Microfono bloccato'],
		['storage', 'Memoria piena: libera spazio']
	] as const)('says %s, on screen and to a screen reader', (trouble, said) => {
		recorder.world = 'valdoria';
		recorder.state = 'trouble';
		recorder.trouble = trouble;
		const body = mark();
		expect(announced(body)).toBe(said);
		expect(body).toContain(`title="${said}"`);
		expect(body).not.toContain('Registro');
	});
});
