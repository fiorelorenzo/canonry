/**
 * A part of a page arrives when it is reached. Only what starts below the window waits, so
 * nothing on screen blinks, and with no script, or with reduced motion, nothing waits at all.
 */
export function arrive(node: HTMLElement) {
	if (
		window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
		node.getBoundingClientRect().top < window.innerHeight
	)
		return;
	node.classList.add('arrive', 'arrive-wait');
	const seen = new IntersectionObserver(
		([entry]) => {
			// Also once it is above the window: a jump down the page passes it unseen.
			if (!entry!.isIntersecting && entry!.boundingClientRect.top > 0) return;
			node.classList.remove('arrive-wait');
			seen.disconnect();
		},
		{ rootMargin: '0px 0px -12% 0px' }
	);
	seen.observe(node);
	return () => seen.disconnect();
}

/** Runs `start` once, when the element comes within `margin` of the window. */
export function whenNear(start: () => void, margin = '0px', threshold = 0) {
	return (node: Element) => {
		const seen = new IntersectionObserver(
			([entry]) => {
				if (!entry!.isIntersecting) return;
				seen.disconnect();
				start();
			},
			{ rootMargin: margin, threshold }
		);
		seen.observe(node);
		return () => seen.disconnect();
	};
}
