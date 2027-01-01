import { describe, expect, it } from 'vitest';
import { pastedPicture } from './paste.ts';

const picture = { type: 'image/png' } as File;
const clipboard = (types: string[], files: File[]) => ({ types, files }) as unknown as DataTransfer;
const field = { closest: () => ({}) } as unknown as EventTarget;
const stage = { closest: () => null } as unknown as EventTarget;

describe('a paste on the pictures page', () => {
	it('uploads a picture, unless the text with it is being pasted into a field', () => {
		const document = clipboard(['text/plain', 'Files'], [picture]);
		expect(pastedPicture(document, field)).toBeNull();
		expect(pastedPicture(document, stage)).toBe(picture);
		expect(pastedPicture(clipboard(['Files'], [picture]), field)).toBe(picture);
		expect(pastedPicture(clipboard(['text/plain'], []), stage)).toBeNull();
	});
});
