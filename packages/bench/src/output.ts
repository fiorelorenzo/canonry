/**
 * The one gate everything written to stdout and stderr goes through while a run lasts, the
 * product's `console.*` included. While a private world runs nothing but the bench's own lines
 * gets out; the product's line per model call never does, since the run's record holds them all.
 */
export interface Output {
	/** A line of the bench's own: ids and numbers only. */
	say(line: string): void;
	/** Whether what others write is withheld. */
	mute(on: boolean): void;
	/** Gives the streams back. */
	restore(): void;
}

export function gateOutput(
	streams: NodeJS.WriteStream[] = [process.stdout, process.stderr]
): Output {
	let muted = false;
	const originals = streams.map((stream) => stream.write);
	streams.forEach((stream, at) => {
		const write = originals[at]!;
		stream.write = ((...args: Parameters<typeof write>) => {
			const [chunk] = args;
			const dropped =
				muted || (typeof chunk === 'string' && chunk.startsWith('{"event":"model_call"'));
			if (!dropped) return write.apply(stream, args);
			const done = args.at(-1);
			if (typeof done === 'function') queueMicrotask(() => done());
			return true;
		}) as typeof write;
	});
	return {
		say: (line) => originals[0]!.call(streams[0], `${line}\n`),
		mute: (on) => {
			muted = on;
		},
		restore: () => {
			streams.forEach((stream, at) => {
				stream.write = originals[at]!;
			});
		}
	};
}
