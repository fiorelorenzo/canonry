import { describe, expect, it } from 'vitest';
import { CallGate } from './call-gate.js';

describe('CallGate (LOR-1998)', () => {
	it('lets a call cancelled before it arrived leave a wait at once', async () => {
		const gate = new CallGate(2, [60_000]);
		const first = new AbortController();
		const refused = gate.call(async () => {
			throw Object.assign(new Error('slow down'), { statusCode: 429 });
		}, first.signal);
		const left = expect(refused).rejects.toThrow();
		await new Promise((resolve) => setTimeout(resolve, 10));

		const cancelled = new AbortController();
		cancelled.abort();
		await expect(gate.call(async () => 'sent', cancelled.signal)).rejects.toThrow(/abort/i);

		first.abort();
		await left;
	}, 5000);
});
