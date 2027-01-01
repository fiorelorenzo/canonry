import { describe, expect, it } from 'vitest';
import {
	clearDraft,
	draftKey,
	readDraft,
	settleSave,
	writeDraft,
	type DraftStorage
} from './writing-draft';

function memory(): DraftStorage {
	const map = new Map<string, string>();
	return {
		getItem: (key) => map.get(key) ?? null,
		setItem: (key, value) => void map.set(key, value),
		removeItem: (key) => void map.delete(key),
		key: (i) => [...map.keys()][i] ?? null,
		get length() {
			return map.size;
		}
	};
}

const broken: DraftStorage = {
	getItem: () => {
		throw new Error('blocked');
	},
	setItem: () => {
		throw new Error('quota');
	},
	removeItem: () => {
		throw new Error('blocked');
	},
	key: () => null,
	length: 0
};

describe('the unsaved writing draft', () => {
	it('keeps the text and where it started, per account and entry', () => {
		const storage = memory();
		writeDraft(storage, draftKey('gm', 'a'), { body: 'new', base: 'old' });
		expect(readDraft(storage, draftKey('gm', 'a'))).toEqual({ body: 'new', base: 'old' });
		expect(readDraft(storage, draftKey('gm', 'b'))).toBeNull();
		expect(readDraft(storage, draftKey('other', 'a'))).toBeNull();
		clearDraft(storage, draftKey('gm', 'a'), 'new');
		expect(readDraft(storage, draftKey('gm', 'a'))).toBeNull();
	});

	it('leaves another tab’s draft of the same entry where it is', () => {
		const storage = memory();
		writeDraft(storage, 'k', { body: 'the other tab', base: 'old' });
		clearDraft(storage, 'k', 'this tab');
		expect(readDraft(storage, 'k')?.body).toBe('the other tab');
		settleSave(storage, 'k', { sent: 'this tab', current: 'this tab', saved: 'this tab' });
		expect(readDraft(storage, 'k')?.body).toBe('the other tab');
	});

	it('keeps what was typed while the save was on its way, and keeps writing', () => {
		const storage = memory();
		writeDraft(storage, 'k', { body: 'sent', base: 'old' });
		expect(settleSave(storage, 'k', { sent: 'sent', current: 'sent', saved: 'sent' })).toBe(
			'leave'
		);
		expect(readDraft(storage, 'k')).toBeNull();

		const more = { sent: 'sent', current: 'sent and more', saved: 'sent' };
		expect(settleSave(storage, 'k', more)).toBe('stay');
		expect(readDraft(storage, 'k')).toEqual({ body: 'sent and more', base: 'sent' });
	});

	it('forgets a draft that went back to where it started', () => {
		const storage = memory();
		writeDraft(storage, 'k', { body: 'new', base: 'old' });
		writeDraft(storage, 'k', { body: 'old', base: 'old' });
		expect(readDraft(storage, 'k')).toBeNull();
	});

	it('reads a value that is not a draft, or a storage that throws, as no draft', () => {
		const storage = memory();
		storage.setItem('k', '{"body":1}');
		expect(readDraft(storage, 'k')).toBeNull();
		storage.setItem('k', 'not json');
		expect(readDraft(storage, 'k')).toBeNull();
		expect(readDraft(broken, 'k')).toBeNull();
		expect(() => writeDraft(broken, 'k', { body: 'a', base: 'b' })).not.toThrow();
		expect(() => clearDraft(broken, 'k', 'a')).not.toThrow();
	});
});
