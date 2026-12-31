/**
 * The one frame loop of a map. A frame is asked for only while it would show something: the map
 * is on screen, the page is not hidden, motion is allowed and the last frame said there was
 * more to come.
 */
export interface Frames {
	request(run: (now: number) => void): number;
	cancel(id: number): void;
}

export interface LoopState {
	onScreen: boolean;
	pageHidden: boolean;
	/** Reduced motion, or paused. */
	still: boolean;
}

export function createLoop(
	/** Advances by `seconds` and draws; answers whether there is more to show. */
	tick: (seconds: number) => boolean,
	frames: Frames = {
		request: (run) => requestAnimationFrame(run),
		cancel: (id) => cancelAnimationFrame(id)
	}
) {
	const state: LoopState = { onScreen: true, pageHidden: false, still: false };
	let id: number | null = null;
	let last: number | null = null;
	const allowed = () => state.onScreen && !state.pageHidden && !state.still;

	function run(now: number) {
		id = null;
		// A long pause is not one long step: a tab left alone resumes where it was.
		const seconds = last === null ? 1 / 60 : Math.min(1 / 30, Math.max(0, now - last) / 1000);
		last = now;
		if (tick(seconds) && allowed()) id ??= frames.request(run);
		else if (id === null) last = null;
	}

	function stop() {
		if (id !== null) frames.cancel(id);
		id = null;
		last = null;
	}

	/** Asks for a frame, unless one is asked for already or none may run. */
	function wake() {
		if (id === null && allowed()) id = frames.request(run);
	}

	return {
		wake,
		stop,
		set(next: Partial<LoopState>) {
			Object.assign(state, next);
			if (!allowed()) stop();
			else wake();
		},
		get running() {
			return id !== null;
		},
		get state(): Readonly<LoopState> {
			return state;
		}
	};
}
