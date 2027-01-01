/** LOR-2266: `?` opens the list of shortcuts, and the list reads its chords from `SHORTCUTS`. */
import { describe, expect, it } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import { isHelpKey } from './shortcut-help.svelte.ts';
import { shortcutGroups } from './shortcuts-list.ts';

const press = (key: string, target: Partial<HTMLElement> | null = null, ctrlKey = false) =>
	isHelpKey({ key, ctrlKey, metaKey: false, altKey: false, target: target as EventTarget | null });

describe('the shortcut list', () => {
	it('opens on ? and leaves it to a field that is being typed in', () => {
		expect(press('?')).toBe(true);
		expect(press('?', { tagName: 'TEXTAREA' })).toBe(false);
		expect(press('?', { tagName: 'DIV', isContentEditable: true })).toBe(false);
		expect(press('?', null, true)).toBe(false);
		expect(press('/')).toBe(false);
	});

	it('shows each chord as this platform presses it', () => {
		const keys = (platform: 'mac' | 'other') =>
			shortcutGroups(messages('en').shell.shortcuts, platform).flatMap((group) =>
				group.rows.flatMap((row) => row.keys)
			);
		expect(keys('other')).toEqual(expect.arrayContaining(['Ctrl+K', 'Ctrl+.', 'Ctrl+S']));
		expect(keys('mac')).toContain('⌘+Shift+A'.replace('Shift', '⇧'));
	});
});
