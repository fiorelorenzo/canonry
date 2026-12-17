/**
 * The MCP adapter with no database and no auth: tools that answer, refuse and break on purpose,
 * served through the SDK's own handler and driven by its own client. What it holds is what the
 * adapter alone is responsible for: the `universe` argument is added for a client and never reaches
 * a tool, a result carries both the text and the structured content, a tool's own refusal is
 * shown to the model as it was worded, a gate's refusal is shown and the tool never runs, and a
 * failure nobody planned shows the model nothing of what was thrown.
 */
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { ToolContext } from '../context.js';
import { ToolError, defineTool } from '../tool.js';
import {
	McpRefusal,
	mcpInputSchema,
	registerMcpTools,
	type McpCallGate,
	type McpToolResult
} from './mcp.js';

const annotations = {
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: false
};

const seen: unknown[] = [];

const echo = defineTool({
	name: 'echo',
	title: 'Echo',
	description: 'Returns what it was given.',
	inputSchema: z.object({ word: z.string() }),
	outputSchema: z.object({ word: z.string() }),
	annotations,
	scope: 'canon:read',
	async run(_ctx, input) {
		seen.push(input);
		return { word: input.word };
	}
});

const refuses = defineTool({
	name: 'refuses',
	title: 'Refuses',
	description: 'Always says not found.',
	inputSchema: z.object({}),
	outputSchema: z.object({}),
	annotations,
	scope: 'canon:read',
	async run() {
		throw new ToolError('not_found', 'No entry "Aldric" in this world.');
	}
});

const breaks = defineTool({
	name: 'breaks',
	title: 'Breaks',
	description: 'Throws something nobody planned for.',
	inputSchema: z.object({}),
	outputSchema: z.object({}),
	annotations,
	scope: 'canon:read',
	async run() {
		throw new Error('connection to 10.0.0.7 refused while reading "Aldric Vane"');
	}
});

describe('the MCP adapter', () => {
	const open: Client[] = [];
	afterEach(async () => {
		seen.length = 0;
		await Promise.all(open.splice(0).map((client) => client.close()));
	});

	/** Serves `echo`, `refuses` and `breaks` behind `gate`, and reports every `done` it was given. */
	async function connect(gate: McpCallGate) {
		const handler = createMcpHandler(() => {
			const server = new McpServer({ name: 'test', version: '1.0.0' });
			registerMcpTools(server, [echo, refuses, breaks], gate);
			return server;
		});
		const transport = new StreamableHTTPClientTransport(new URL('http://test.local/mcp'), {
			fetch: (url, init) => handler.fetch(new Request(url, init))
		});
		const client = new Client(
			{ name: 'harness', version: '1.0.0' },
			{ versionNegotiation: { mode: 'auto' } }
		);
		await client.connect(transport);
		open.push(client);
		return client;
	}

	const text = (result: { content?: unknown }) =>
		Array.isArray(result.content)
			? result.content.map((block) => (typeof block?.text === 'string' ? block.text : '')).join('')
			: '';

	function recordingGate() {
		const calls: { tool: string; universe: string | undefined; result?: McpToolResult }[] = [];
		const gate: McpCallGate = async (definition, universe) => {
			const entry: (typeof calls)[number] = { tool: definition.name, universe };
			calls.push(entry);
			return {
				ctx: {} as ToolContext,
				done: async (result) => {
					entry.result = result;
				}
			};
		};
		return { calls, gate };
	}

	it('adds the universe argument for a client and keeps it away from the tool', async () => {
		const { calls, gate } = recordingGate();
		const client = await connect(gate);
		const listed = (await client.listTools()).tools.find((tool) => tool.name === 'echo');
		expect(Object.keys(listed?.inputSchema.properties ?? {}).sort()).toEqual(['universe', 'word']);
		expect(listed?.inputSchema.required).toEqual(['word']);

		const result = await client.callTool({
			name: 'echo',
			arguments: { word: 'ferry', universe: 'valdoria' }
		});
		expect(result.structuredContent).toEqual({ word: 'ferry' });
		expect(JSON.parse(text(result))).toEqual({ word: 'ferry' });
		expect(seen).toEqual([{ word: 'ferry' }]);
		expect(calls).toEqual([{ tool: 'echo', universe: 'valdoria', result: { kind: 'ok' } }]);
	});

	it('passes no universe when the client names none', async () => {
		const { calls, gate } = recordingGate();
		const client = await connect(gate);
		await client.callTool({ name: 'echo', arguments: { word: 'ferry' } });
		expect(calls[0]?.universe).toBeUndefined();
	});

	it('shows a tool’s own refusal as worded and reports it as a tool error with its code', async () => {
		const { calls, gate } = recordingGate();
		const client = await connect(gate);
		const result = await client.callTool({ name: 'refuses', arguments: {} });
		expect(result.isError).toBe(true);
		expect(text(result)).toBe('No entry "Aldric" in this world.');
		expect(calls[0]?.result).toEqual({ kind: 'tool_error', code: 'not_found' });
	});

	it('shows nothing of what an unplanned failure threw, and logs it instead', async () => {
		const { calls, gate } = recordingGate();
		const client = await connect(gate);
		const result = await client.callTool({ name: 'breaks', arguments: {} });
		expect(result.isError).toBe(true);
		expect(text(result)).not.toMatch(/10\.0\.0\.7|Aldric/);
		expect(text(result)).toMatch(/could not complete/i);
		expect(calls[0]?.result).toEqual({ kind: 'error' });
	});

	it('does not run the tool when the gate refuses, and shows the gate’s words', async () => {
		const client = await connect(async () => {
			throw new McpRefusal('Wait 12 seconds and try again.');
		});
		const result = await client.callTool({ name: 'echo', arguments: { word: 'ferry' } });
		expect(result.isError).toBe(true);
		expect(text(result)).toBe('Wait 12 seconds and try again.');
		expect(seen).toEqual([]);
	});

	it('hides a failing gate behind the same generic message', async () => {
		const client = await connect(async () => {
			throw new Error('password authentication failed for user "canonry"');
		});
		const result = await client.callTool({ name: 'echo', arguments: { word: 'ferry' } });
		expect(result.isError).toBe(true);
		expect(text(result)).not.toContain('password');
		expect(seen).toEqual([]);
	});

	it('refuses a tool whose input is not an object, or already has a universe argument', () => {
		const clash = defineTool({
			...refuses,
			name: 'clash',
			inputSchema: z.object({ universe: z.string() }),
			run: async () => ({})
		});
		expect(() => mcpInputSchema(clash)).toThrow(/already has an argument named "universe"/);
		const union = defineTool({
			...refuses,
			name: 'union',
			inputSchema: z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]),
			run: async () => ({})
		});
		expect(() => mcpInputSchema(union)).toThrow(/not an object/);
	});
});
