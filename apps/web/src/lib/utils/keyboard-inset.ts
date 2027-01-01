/**
 * How much of the window's foot a phone's keyboard covers, in pixels: it covers the page without
 * resizing it, so what stands at the foot has to move up by this. `top` is how far the browser
 * scrolled the page under the keyboard, which is where a full-window surface has to start. `set`
 * hears every change; the answer stops listening.
 */
export function watchKeyboard(
	set: (covered: number, top: number) => void
): (() => void) | undefined {
	const view = window.visualViewport;
	if (!view) return;
	const read = () => {
		const covered = Math.max(0, window.innerHeight - view.height - view.offsetTop);
		// Less than this is a browser's own bar coming and going, and a zoomed page is no keyboard.
		const open = covered > 100 && view.scale <= 1;
		set(open ? covered : 0, open ? view.offsetTop : 0);
	};
	read();
	view.addEventListener('resize', read);
	view.addEventListener('scroll', read);
	return () => {
		view.removeEventListener('resize', read);
		view.removeEventListener('scroll', read);
	};
}
