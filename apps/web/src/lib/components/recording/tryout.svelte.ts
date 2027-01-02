/**
 * LOR-2284: the inputs the start sheet tries before anything is recorded. Closing the sheet lets go
 * of them, also of one the browser hands over afterwards, once the person answers its question.
 */
import type { Input } from './capture.ts';

interface Sources {
	microphone(deviceId: string | null, mode: 'room' | 'call'): Promise<Input>;
	callSound(): Promise<Input>;
	meter(input: Input, onLevel: (rms: number) => void): () => void;
}

interface Tried {
	input: Input;
	unmeter: () => void;
}

export class Tryout {
	micLevel = $state(0);
	callLevel = $state(0);
	private micTried = $state.raw<Tried | null>(null);
	private callTried = $state.raw<Tried | null>(null);
	private closed = false;
	/** Which request for each input is the latest. */
	private turns = { mic: 0, call: 0 };

	constructor(private readonly sources: Sources) {}

	get mic(): Input | null {
		return this.micTried?.input ?? null;
	}

	get call(): Input | null {
		return this.callTried?.input ?? null;
	}

	/** Takes the microphone, to show that it hears. Null when it is no longer wanted. */
	async listen(deviceId: string | null, mode: 'room' | 'call'): Promise<Input | null> {
		this.dropMic();
		const turn = this.turns.mic;
		const input = await this.sources.microphone(deviceId, mode);
		if (this.closed || turn !== this.turns.mic) {
			input.stop();
			return null;
		}
		const unmeter = this.sources.meter(input, (rms) => (this.micLevel = rms));
		this.micTried = { input, unmeter };
		return input;
	}

	/** Takes the sound of the call, from the press that asks for it. */
	async share(): Promise<void> {
		this.dropCall();
		const turn = this.turns.call;
		const input = await this.sources.callSound();
		if (this.closed || turn !== this.turns.call) return input.stop();
		const unmeter = this.sources.meter(input, (rms) => (this.callLevel = rms));
		this.callTried = { input, unmeter };
		input.onEnded(() => this.dropCall());
	}

	dropMic(): void {
		this.turns.mic++;
		this.micTried?.unmeter();
		this.micTried?.input.stop();
		this.micTried = null;
		this.micLevel = 0;
	}

	dropCall(): void {
		this.turns.call++;
		this.callTried?.unmeter();
		this.callTried?.input.stop();
		this.callTried = null;
		this.callLevel = 0;
	}

	/** Gives the inputs to the recorder, which stops them from then on. */
	hand(): { mic: Input | null; call: Input | null } {
		const given = { mic: this.mic, call: this.call };
		this.micTried?.unmeter();
		this.callTried?.unmeter();
		this.micTried = this.callTried = null;
		return given;
	}

	close(): void {
		this.closed = true;
		this.dropMic();
		this.dropCall();
	}
}
