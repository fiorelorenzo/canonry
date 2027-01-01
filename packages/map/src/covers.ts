/**
 * LOR-2261: the pictures on the tokens. They come in as plain urls (small ones: the host serves a
 * thumbnail), are asked for only when a token large enough to show one is drawn, a few at a
 * time, and fade in over the token that is already there, so nothing jumps.
 */

/** RD6's `duration-change`, which a canvas cannot read from a class. It is a fade, so it is kept
 * under reduced motion; a map that draws no frames shows the picture at once. */
const FADE_MS = 200;
const AT_ONCE = 8;
/** Composing a token costs about a tenth of a millisecond; a zoom that wants hundreds of new
 * ones gets them over a few frames. */
const PER_FRAME = 24;

export interface Covers {
	/** The picture and how opaque to draw it, or null while there is none to draw. */
	get(url: string): { image: HTMLImageElement; alpha: number } | null;
	/** Set when a picture was drawn part way in, or left for later: another frame is owed. */
	fading: boolean;
	/** How many more tokens this frame may compose. */
	budget: number;
	/** Starts a frame. */
	frame(): void;
	/** Drops what is waiting to be asked for; what is on its way tells nobody. */
	destroy(): void;
	/** False for a map that draws no frames of its own. */
	fades: boolean;
}

export function createCovers(loaded: () => void): Covers {
	const held = new Map<string, { image: HTMLImageElement; since: number | null }>();
	const waiting: string[] = [];
	let loading = 0;
	let gone = false;

	function next() {
		while (loading < AT_ONCE && waiting.length > 0) {
			const url = waiting.shift()!;
			const entry = held.get(url)!;
			loading++;
			const done = (ok: boolean) => {
				loading--;
				if (gone) return;
				if (ok) {
					entry.since = performance.now();
					loaded();
				}
				next();
			};
			entry.image.src = url;
			// Decoded before it counts as here, so no frame waits for it. A picture that is gone
			// leaves the token as it is.
			entry.image.decode().then(
				() => done(true),
				() => done(false)
			);
		}
	}

	const covers: Covers = {
		fading: false,
		fades: true,
		budget: PER_FRAME,
		frame() {
			covers.fading = false;
			// A map that draws no further frames has to do it all in this one.
			covers.budget = covers.fades ? PER_FRAME : Infinity;
		},
		destroy() {
			gone = true;
			waiting.length = 0;
		},
		get(url) {
			const entry = held.get(url);
			if (!entry) {
				held.set(url, { image: new Image(), since: null });
				waiting.push(url);
				next();
				return null;
			}
			if (entry.since === null) return null;
			const alpha = covers.fades ? Math.min(1, (performance.now() - entry.since) / FADE_MS) : 1;
			if (alpha < 1) covers.fading = true;
			return { image: entry.image, alpha };
		}
	};
	return covers;
}
