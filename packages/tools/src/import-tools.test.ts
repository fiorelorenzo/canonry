/**
 * LOR-1244: the import loop's tools are defined with the others, under `import:job`, and no
 * connected assistant can be offered one.
 */
import { MCP_SCOPES, isMcpScope } from '@canonry/db';
import { McpServer } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { registerMcpTools } from './adapters/mcp.js';
import { ALL_TOOLS, IMPORT_TOOLS, toolsForScopes } from './registry.js';
import type { McpToolDefinition } from './tool.js';
import { IMPORT_TOOL_NAMES } from './tools/import.js';

describe('the import tools', () => {
	it('are the eight of SPEC §6.3, all under import:job and none beside the others', () => {
		expect(IMPORT_TOOLS.map((tool) => tool.name)).toEqual([...IMPORT_TOOL_NAMES]);
		expect(new Set(IMPORT_TOOLS.map((tool) => tool.scope))).toEqual(new Set(['import:job']));
		const others = ALL_TOOLS.map((tool) => tool.name);
		expect(IMPORT_TOOL_NAMES.filter((name) => others.includes(name))).toEqual([]);
	});

	it('cannot be reached by any scope a connection can be granted', () => {
		expect(isMcpScope('import:job')).toBe(false);
		expect(toolsForScopes(IMPORT_TOOLS, MCP_SCOPES)).toEqual([]);
		// Even a caller that somehow held the scope gets nothing from what an assistant is offered.
		expect(toolsForScopes(ALL_TOOLS, ['import:job'])).toEqual([]);
	});

	it('are refused by the MCP adapter one by one, however they are handed to it', () => {
		for (const definition of IMPORT_TOOLS) {
			const server = new McpServer({ name: 'canonry', version: '0' });
			expect(() =>
				registerMcpTools(server, [definition as unknown as McpToolDefinition], async () => {
					throw new Error('never reached');
				})
			).toThrow(definition.name);
		}
	});
});
