/**
 * LOR-2284: what the recorder needs of the browser: the microphone, the sound of a call, a run of
 * the recorder, the level of what arrives, the screen kept awake. One interface, so the recorder's
 * own rules are tested with none of it.
 */

export interface Input {
	label: string;
	deviceId: string | null;
	/** The device is gone or the permission was taken back; not when `stop` was called. */
	onEnded(handler: () => void): void;
	/** The system took the microphone for a while (a phone call, a locked screen) or gave it back. */
	onMuted(handler: (muted: boolean) => void): void;
	enable(on: boolean): void;
	stop(): void;
}

export interface Run {
	/** Resolves once the last piece has been handed over. */
	stop(): Promise<void>;
}

export interface Platform {
	now(): number;
	every(ms: number, work: () => void): () => void;
	microphone(deviceId: string | null, mode: 'room' | 'call'): Promise<Input>;
	/** The sound of a call in another tab: the browser asks which. */
	call(): Promise<Input>;
	/** `at` is the moment the piece was handed over: its sound ends no later. */
	record(input: Input, onPiece: (bytes: ArrayBuffer, at: number) => void): Run;
	/**
	 * Takes the recording for this tab, until the answer's function is called. Null when another tab
	 * has it and `steal` is not set; `lost` runs when one takes it from this tab.
	 */
	hold(recordingId: string, steal: boolean, lost: () => void): Promise<(() => void) | null>;
	/** Whether a tab of this browser is recording it. */
	held(recordingId: string): Promise<boolean>;
	/** The loudness of what arrives, about ten times a second, 0 to 1. */
	level(input: Input, onLevel: (rms: number) => void): () => void;
	/** Keeps the screen awake; null where the browser cannot. */
	wakeLock(): Promise<(() => void) | null>;
	onVisible(handler: () => void): () => void;
	onOnline(handler: () => void): () => void;
	/** The battery's level while it is low and not charging, else null. */
	battery(handler: (low: number | null) => void): () => void;
	/** The tab's title starts with `prefix`, or is the page's own again. */
	title(prefix: string | null): void;
	/** Closing the tab asks first. */
	guard(on: boolean): void;
}

/** One piece every five seconds: what a crash can lose. */
export const PIECE_MS = 5000;
const LOW_BATTERY = 0.2;
const lockOf = (recordingId: string) => `canonry-recording-hold:${recordingId}`;

export class NoCallSound extends Error {}

const inputOf = (stream: MediaStream, deviceId: string | null): Input => {
	const track = stream.getAudioTracks()[0]!;
	const input: Input & { stream: MediaStream } = {
		stream,
		label: track.label,
		deviceId,
		onEnded: (handler) => track.addEventListener('ended', handler),
		onMuted: (handler) => {
			track.addEventListener('mute', () => handler(true));
			track.addEventListener('unmute', () => handler(false));
		},
		enable: (on) => {
			track.enabled = on;
		},
		stop: () => {
			for (const one of stream.getTracks()) one.stop();
		}
	};
	return input;
};

const streamOf = (input: Input) => (input as Input & { stream: MediaStream }).stream;

const mimeType = () =>
	['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4'].find((type) =>
		MediaRecorder.isTypeSupported(type)
	);

export function browserPlatform(): Platform {
	let context: AudioContext | null = null;
	let worklet: Promise<void> | null = null;
	let titled: string | null = null;
	const warn = (event: BeforeUnloadEvent) => event.preventDefault();

	return {
		now: () => Date.now(),
		every(ms, work) {
			const timer = setInterval(work, ms);
			return () => clearInterval(timer);
		},
		async microphone(deviceId, mode) {
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: {
					...(deviceId ? { deviceId: { exact: deviceId } } : {}),
					channelCount: 1,
					// Around a table the filters take the far voices away; beside a call they keep its
					// sound from being heard twice.
					echoCancellation: mode === 'call',
					noiseSuppression: false,
					autoGainControl: true
				}
			});
			return inputOf(stream, stream.getAudioTracks()[0]!.getSettings().deviceId ?? deviceId);
		},
		async call() {
			const stream = await navigator.mediaDevices.getDisplayMedia({
				video: true,
				audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
			});
			for (const video of stream.getVideoTracks()) {
				video.stop();
				stream.removeTrack(video);
			}
			if (stream.getAudioTracks().length === 0) throw new NoCallSound();
			return inputOf(stream, null);
		},
		record(input, onPiece) {
			const type = mimeType();
			const recorder = new MediaRecorder(streamOf(input), {
				...(type ? { mimeType: type } : {}),
				audioBitsPerSecond: 32_000
			});
			let handed = Promise.resolve();
			recorder.ondataavailable = ({ data }) => {
				if (data.size === 0) return;
				const at = Date.now();
				handed = handed.then(async () => onPiece(await data.arrayBuffer(), at));
			};
			const stopped = Promise.withResolvers<void>();
			recorder.onstop = () => stopped.resolve();
			recorder.start(PIECE_MS);
			return {
				async stop() {
					if (recorder.state !== 'inactive') {
						recorder.stop();
						await stopped.promise;
					}
					await handed;
				}
			};
		},
		level(input, onLevel) {
			context ??= new AudioContext();
			const audio = context;
			void audio.resume();
			worklet ??= audio.audioWorklet.addModule('/recording-level.js');
			const source = audio.createMediaStreamSource(streamOf(input));
			let node: AudioWorkletNode | null = null;
			let stopped = false;
			void worklet.then(() => {
				if (stopped) return;
				node = new AudioWorkletNode(audio, 'recording-level', { numberOfOutputs: 0 });
				node.port.onmessage = ({ data }) => onLevel(data as number);
				source.connect(node);
			});
			return () => {
				stopped = true;
				node?.port.close();
				source.disconnect();
			};
		},
		async hold(recordingId, steal, lost) {
			if (!navigator.locks) return () => {};
			const granted = Promise.withResolvers<(() => void) | null>();
			navigator.locks
				.request(lockOf(recordingId), steal ? { steal } : { ifAvailable: true }, (lock) => {
					if (!lock) return granted.resolve(null);
					const released = Promise.withResolvers<void>();
					granted.resolve(released.resolve);
					return released.promise;
				})
				// Another tab stole it.
				.catch(lost);
			return granted.promise;
		},
		async held(recordingId) {
			const { held } = (await navigator.locks?.query()) ?? {};
			return held?.some((lock) => lock.name === lockOf(recordingId)) ?? false;
		},
		async wakeLock() {
			try {
				const lock = await navigator.wakeLock.request('screen');
				return () => void lock.release();
			} catch {
				return null;
			}
		},
		onVisible(handler) {
			const listen = () => {
				if (document.visibilityState === 'visible') {
					void context?.resume();
					handler();
				}
			};
			document.addEventListener('visibilitychange', listen);
			return () => document.removeEventListener('visibilitychange', listen);
		},
		onOnline(handler) {
			addEventListener('online', handler);
			return () => removeEventListener('online', handler);
		},
		battery(handler) {
			type Battery = EventTarget & { level: number; charging: boolean };
			const get = (navigator as Navigator & { getBattery?: () => Promise<Battery> }).getBattery;
			if (!get) return () => {};
			let battery: Battery | null = null;
			const read = () =>
				handler(
					battery && !battery.charging && battery.level <= LOW_BATTERY ? battery.level : null
				);
			void get.call(navigator).then((found) => {
				battery = found;
				found.addEventListener('levelchange', read);
				found.addEventListener('chargingchange', read);
				read();
			});
			return () => {
				battery?.removeEventListener('levelchange', read);
				battery?.removeEventListener('chargingchange', read);
			};
		},
		title(prefix) {
			const own =
				titled && document.title.startsWith(titled)
					? document.title.slice(titled.length)
					: document.title;
			titled = prefix;
			const next = (prefix ?? '') + own;
			if (document.title !== next) document.title = next;
		},
		guard(on) {
			if (on) addEventListener('beforeunload', warn);
			else removeEventListener('beforeunload', warn);
		}
	};
}
