import { describe, expect, it } from 'vitest';
import { benchDatabaseName } from './bench-db.js';

const url = (name: string) => `postgres://u:p@127.0.0.1:55432/${name}`;

describe('benchDatabaseName', () => {
	it('takes a name ending in _bench', () => {
		expect(benchDatabaseName(url('canonry_w1886_bench'))).toBe('canonry_w1886_bench');
	});

	it.each(['canonry', 'canonry_demo', 'canonry_bench_demo', 'canonry_e2e', 'x";drop_bench'])(
		'refuses %s',
		(name) => {
			expect(() => benchDatabaseName(url(name))).toThrow(/_bench/);
		}
	);
});
