import { describe, expect, it } from 'vitest';
import { gateOutput } from './output.js';

describe('gateOutput', () => {
	it('lets only the bench speak while muted, and never a model call line', () => {
		const written: string[] = [];
		const stream = {
			write: (chunk: string) => {
				written.push(chunk);
				return true;
			}
		} as unknown as NodeJS.WriteStream;
		const output = gateOutput([stream]);
		stream.write('{"event":"model_call","x":1}\n');
		stream.write('a warning\n');
		output.mute(true);
		stream.write('the baron did it\n');
		output.say('ask/luca/p-1 ok');
		output.restore();
		stream.write('after\n');
		expect(written).toEqual(['a warning\n', 'ask/luca/p-1 ok\n', 'after\n']);
	});
});
