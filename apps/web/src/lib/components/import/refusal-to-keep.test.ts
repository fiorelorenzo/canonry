/**
 * LOR-1702: a "server busy" answer to Start or to a second preview must not replace the preview,
 * or the GM uploads the file again.
 */
import { describe, expect, it } from 'vitest';
import { refusalToKeep } from './refusal-to-keep.ts';

describe('refusalToKeep', () => {
	it('keeps the preview when a stored file could not be read for lack of a place', () => {
		expect(
			refusalToKeep({ type: 'failure', status: 429, data: { error: 'busy' }, location: '/' })
		).toBe('busy');
	});

	it('keeps it when the request guard refused before any action ran', () => {
		expect(
			refusalToKeep({ type: 'error', status: 429, error: { message: 'busy', status: 429 } })
		).toBe('busy');
	});

	it('applies a refusal that carries its own preview, and every other answer', () => {
		expect(
			refusalToKeep({
				type: 'failure',
				status: 429,
				data: { tempId: 'a', error: 'busy' },
				location: '/'
			})
		).toBeNull();
		expect(
			refusalToKeep({ type: 'failure', status: 400, data: { error: 'lost' }, location: '/' })
		).toBeNull();
		expect(
			refusalToKeep({ type: 'success', status: 200, data: { tempId: 'a' }, location: '/' })
		).toBeNull();
	});
});
