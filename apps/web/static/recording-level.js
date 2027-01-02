/* LOR-2284: how loud the microphone is, ten times a second, measured on the audio thread, which
 * keeps going while the page is in the background. Static because the app's scripts are its own
 * files only (CSP). */
class RecordingLevel extends AudioWorkletProcessor {
	constructor() {
		super();
		this.sum = 0;
		this.count = 0;
	}

	process(inputs) {
		const samples = inputs[0]?.[0];
		if (samples) {
			for (let i = 0; i < samples.length; i++) this.sum += samples[i] * samples[i];
			this.count += samples.length;
		}
		if (this.count >= sampleRate / 10) {
			this.port.postMessage(Math.sqrt(this.sum / this.count));
			this.sum = 0;
			this.count = 0;
		}
		return true;
	}
}

registerProcessor('recording-level', RecordingLevel);
