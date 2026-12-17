import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		environment: 'node',
		include: ['src/**/*.test.ts'],
		// The read tools run against real tables, so this package creates and migrates its own
		// database rather than depending on another package's run having done it.
		globalSetup: ['src/test-global-setup.ts']
	}
});
