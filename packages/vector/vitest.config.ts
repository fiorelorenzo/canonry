import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		environment: 'node',
		include: ['src/**/*.test.ts'],
		// These tests need the real tables and `pgvector`, so the package creates and migrates
		// its own database (packages/indexing's pattern).
		globalSetup: ['src/test-global-setup.ts'],
		testTimeout: 30000
	}
});
