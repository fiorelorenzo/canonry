import { describe, expect, it } from 'vitest';
import { clearDraft, draftKey, readDraft, writeDraft, type DraftStorage } from './writing-draft';

function memory(): DraftStorage {
	const map = new Map<string, string>();
	return {
		getItem: (key) => map.get(key) ?? null,
		setItem: (key, value) => void map.set(key, value),
		removeItem: (key) => void map.delete(key)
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
	}
};

describe('the unsaved writing draft', () => {
	it('keeps the text and where it started, per account and entry', () => {
		const storage = memory();
		writeDraft(storage, draftKey('gm', 'a'), { body: 'new', base: 'old' });
		expect(readDraft(storage, draftKey('gm', 'a'))).toEqual({ body: 'new', base: 'old' });
		expect(readDraft(storage, draftKey('gm', 'b'))).toBeNull();
		expect(readDraft(storage, draftKey('other', 'a'))).toBeNull();
		clearDraft(storage, draftKey('gm', 'a'));
		expect(readDraft(storage, draftKey('gm', 'a'))).toBeNull();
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
		expect(() => clearDraft(broken, 'k')).not.toThrow();
	});
});
