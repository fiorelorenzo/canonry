import { describe, expect, it, vi } from 'vitest';
import { showPicture } from './show-picture.ts';

describe('a press on a picture', () => {
	it('opens it in the viewer', async () => {
		const open = vi.fn();
		const itself = vi.fn();
		await showPicture(async () => ({ open }), '/p/a.png', itself);
		expect(open).toHaveBeenCalledWith('/p/a.png');
		expect(itself).not.toHaveBeenCalled();
	});

	it('opens the picture itself when the viewer cannot be had', async () => {
		const itself = vi.fn();
		await showPicture(() => Promise.reject(new TypeError('gone')), '/p/a.png', itself);
		expect(itself).toHaveBeenCalledWith('/p/a.png');
	});
});
