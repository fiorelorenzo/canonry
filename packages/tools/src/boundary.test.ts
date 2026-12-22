/**
 * LOR-1311 acceptance: no AI SDK or MCP type appears inside a tool. The design's rule is that a
 * tool is a transport-free function of a context and an input (the same seam `@canonry/import`'s
 * driver interface keeps, SPEC.md §11.2), and the only file allowed to know a transport is its
 * adapter under `src/adapters/`. This reads every other source file of the package and fails on
 * an import of the AI SDK, an MCP SDK, Better Auth (the MCP auth layer) or an adapter.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = new URL('.', import.meta.url).pathname;

const IMPORT_SPECIFIER =
	/(?:\bimport|\bexport)\s[^'"]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)|\brequire\(\s*['"]([^'"]+)['"]\s*\)/g;

/** The module specifiers a source file imports or re-exports, however it spells it. */
export function importsOf(source: string): string[] {
	return [...source.matchAll(IMPORT_SPECIFIER)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? '');
}

/** A transport, and the packages a tool must not reach back into: the copilot, which will depend
 * on this package, the import driver, which already does (LOR-1244), and this package's own
 * adapter entry. */
const TRANSPORT_PACKAGES = [
	/^@canonry\/copilot/,
	/^@canonry\/import(\/|$)/,
	/^@canonry\/tools(\/|$)/,
	/^ai$/,
	/^ai\//,
	/^@ai-sdk\//,
	/^@modelcontextprotocol\//,
	/^better-auth/,
	/^@better-auth\//
];

export function forbiddenImports(source: string): string[] {
	return importsOf(source).filter(
		(specifier) =>
			TRANSPORT_PACKAGES.some((pattern) => pattern.test(specifier)) ||
			// A relative import that reaches an adapter drags its transport in with it.
			/(^|\/)adapters(\/|$)/.test(specifier)
	);
}

function sourceFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return entry.name === 'adapters' ? [] : sourceFiles(path);
		return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
	});
}

describe('the transport boundary', () => {
	it('finds an import of the AI SDK or an MCP SDK however it is written', () => {
		const sources = {
			named: `import { tool } from 'ai';`,
			type: `import type { Tool } from 'ai';`,
			multiline: `import {\n\ttool,\n\tstepCountIs\n} from "ai";`,
			subpath: `import { MockLanguageModelV4 } from 'ai/test';`,
			provider: `import { x } from '@ai-sdk/gateway';`,
			mcp: `import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';`,
			reexport: `export { tool } from 'ai';`,
			sideEffect: `import 'ai';`,
			dynamic: `const m = await import('ai');`,
			cjs: `const m = require('@ai-sdk/provider');`,
			adapter: `import { toAiSdkTools } from '../adapters/ai-sdk.js';`,
			auth: `import { requireMcpAuth } from '@better-auth/mcp';`,
			copilot: `import { runAsk } from '@canonry/copilot';`,
			driver: `import type { JobEvent } from '@canonry/import';`,
			self: `import { toAiSdkTools } from '@canonry/tools/ai-sdk';`
		};
		for (const [name, source] of Object.entries(sources)) {
			expect(forbiddenImports(source), name).not.toEqual([]);
		}
	});

	it('does not mistake a neighbour for a transport', () => {
		const source = [
			`import { z } from 'zod';`,
			`import { aiEnabled } from '@canonry/ai';`,
			`import type { Db } from '@canonry/db';`,
			`import { tool } from './tool.js';`,
			`const x = 'from "ai"';`
		].join('\n');
		expect(forbiddenImports(source)).toEqual([]);
	});

	it('keeps every source file outside src/adapters free of one', () => {
		const files = sourceFiles(SRC);
		expect(files.length).toBeGreaterThan(10);
		const offenders = files
			.map((file) => ({
				file: relative(SRC, file),
				imports: forbiddenImports(readFileSync(file, 'utf8'))
			}))
			.filter((entry) => entry.imports.length > 0);
		expect(offenders).toEqual([]);
	});

	it('leaves each SDK to its own adapter alone', () => {
		const aiSdk = importsOf(readFileSync(join(SRC, 'adapters', 'ai-sdk.ts'), 'utf8'));
		expect(aiSdk).toContain('ai');
		expect(aiSdk.filter((specifier) => /^@modelcontextprotocol\//.test(specifier))).toEqual([]);
		const mcp = importsOf(readFileSync(join(SRC, 'adapters', 'mcp.ts'), 'utf8'));
		expect(mcp).toContain('@modelcontextprotocol/server');
		expect(mcp.filter((specifier) => /^(ai|@ai-sdk\/)/.test(specifier))).toEqual([]);
		const adapters = readdirSync(join(SRC, 'adapters')).filter(
			(name) => !name.endsWith('.test.ts')
		);
		expect(adapters.sort()).toEqual(['ai-sdk.ts', 'mcp.ts']);
	});
});
