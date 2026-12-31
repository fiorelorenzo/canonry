/** LOR-2234: when the list beside the map opens and closes. */
import { describe, expect, it } from 'vitest';
import { panelOpen, type PanelEvent } from './panel.ts';

const PHONE = 390;
const DESKTOP = 1200;

const after = (width: number, ...events: PanelEvent[]) =>
	events.reduce((open, event) => panelOpen(open, event, width), false);

describe('the list beside the map', () => {
	it('opens on arrival only for a named entry, and never over a narrow map', () => {
		expect(after(DESKTOP, { type: 'arrive', asked: true })).toBe(true);
		expect(after(DESKTOP, { type: 'arrive', asked: false })).toBe(false);
		expect(after(PHONE, { type: 'arrive', asked: true })).toBe(false);
	});

	it('comes up with a press or a session that changed links only where there is room', () => {
		for (const event of [{ type: 'press' }, { type: 'settle', changed: true }] as const) {
			expect(after(DESKTOP, event)).toBe(true);
			expect(after(PHONE, event)).toBe(false);
		}
		expect(after(DESKTOP, { type: 'settle', changed: false })).toBe(false);
	});

	it('opens on any map when asked for, and closes when dismissed', () => {
		for (const event of [{ type: 'show' }, { type: 'toggle' }] as const) {
			expect(after(PHONE, event)).toBe(true);
			expect(after(PHONE, event, { type: 'dismiss' })).toBe(false);
		}
		expect(after(DESKTOP, { type: 'toggle' }, { type: 'toggle' })).toBe(false);
	});

	it('stays open while the map is used under it', () => {
		expect(after(PHONE, { type: 'show' }, { type: 'press' })).toBe(true);
		expect(after(PHONE, { type: 'show' }, { type: 'settle', changed: false })).toBe(true);
	});
});
