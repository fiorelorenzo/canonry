/** The seam the recorder fills (LOR-2283). Off until it is built: nothing of it shows. */
export type RecorderState = 'off' | 'asking' | 'on' | 'paused' | 'trouble' | 'ending';

export const recorder = {
	available: false,
	state: 'off' as RecorderState,
	elapsedMs: 0,
	start(): void {},
	pause(): void {},
	resume(): void {},
	mark(): void {},
	note(text: string): void {
		void text;
	},
	stop(): void {}
};
