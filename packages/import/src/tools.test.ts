/**
 * Issue #269: OpenAI's structured-output mode rejects any object schema whose properties
 * are not all listed in `required` - `.default()` and `.optional()` both take a field out
 * of `required` in the JSON Schema Zod's `toJSONSchema` produces, so either one reproduces
 * the same 400 the AI Gateway wraps as a `GatewayInternalServerError` with zero input
 * tokens and a suspiciously constant latency (`entity_propose`'s `aliases`/`images`, found
 * against the real gateway once the same bug was fixed once already in #256's
 * `newEntitySchema`, in Ask's former drafting call).
 *
 * This doesn't name `aliases`/`images` and stop there: it converts every tool schema
 * `createImportTools` hands the model to draft-7 JSON Schema (the same conversion
 * `@ai-sdk/provider-utils`'s `zodSchema()` performs before a request reaches a provider,
 * confirmed against `zod/v4/core`'s `toJSONSchema` with the same `{ target: 'draft-7', io:
 * 'input' }` options that package uses) and asserts every property is required, for all
 * eight tools at once. A schema that adds a new field with `.optional()` or `.default()`
 * tomorrow fails this test the same way `aliases` did, without anyone having to remember to
 * name the new field here.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { InMemorySourceReader } from './sources.js';
import { InMemoryImageStore } from './images.js';
import { createDocumentRunContext, createImportTools } from './tools.js';
import { IMPORT_TOOL_NAMES } from '@canonry/tools';

function toolInputSchemas(): Record<string, z.ZodType> {
	const ctx = createDocumentRunContext('job-1', 'doc-1', 'notes.md');
	const tools = createImportTools(
		ctx,
		{ sources: new InMemorySourceReader({ files: {} }), images: new InMemoryImageStore() },
		new Set(IMPORT_TOOL_NAMES)
	);
	const schemas: Record<string, z.ZodType> = {};
	for (const name of IMPORT_TOOL_NAMES) {
		const schema = tools[name]?.inputSchema;
		if (!schema) throw new Error(`createImportTools did not wire up '${name}'`);
		schemas[name] = schema as z.ZodType;
	}
	return schemas;
}

describe("every import tool's input schema keeps every property in JSON Schema's required (issue #269)", () => {
	const schemas = toolInputSchemas();

	it.each(IMPORT_TOOL_NAMES)('%s', (name) => {
		const schema = schemas[name];
		if (!schema) throw new Error(`no schema captured for '${name}'`);
		const jsonSchema = z.toJSONSchema(schema, { target: 'draft-7', io: 'input' }) as {
			properties?: Record<string, unknown>;
			required?: string[];
		};
		const properties = Object.keys(jsonSchema.properties ?? {});
		const required = jsonSchema.required ?? [];

		// A schema with no properties at all would vacuously pass the assertion below
		// without ever exercising it - every one of the eight tools has at least one
		// property today, and a future one that genuinely takes no input still has to
		// prove that here rather than silently sailing through.
		expect(properties.length).toBeGreaterThan(0);
		expect(required.sort()).toEqual(properties.sort());
	});

	// The regression #269 was actually filed against: a schema property made optional
	// through `.default()` rather than `.optional()` fails the exact same way, and this
	// is the one that shipped once already (`entity_propose`'s `aliases`/`images`).
	it("catches a `.default()` field the way #269's own bug shipped, not just `.optional()`", () => {
		const withDefault = z.object({ a: z.string(), b: z.array(z.string()).default([]) }).strict();
		const jsonSchema = z.toJSONSchema(withDefault, { target: 'draft-7', io: 'input' }) as {
			properties?: Record<string, unknown>;
			required?: string[];
		};
		const properties = Object.keys(jsonSchema.properties ?? {});
		const required = jsonSchema.required ?? [];

		expect(required.sort()).not.toEqual(properties.sort());
		expect(required).not.toContain('b');
	});
});

describe('the evidence of a proposal is a passage of its document (LOR-1964)', () => {
	const PAGE = 'Aldric guards the gate.';

	async function propose(files: Record<string, string>, end: number) {
		const ctx = createDocumentRunContext('job-1', 'doc-1', 'notes.md', null, files['notes.md']);
		const tools = createImportTools(
			ctx,
			{ sources: new InMemorySourceReader({ files }), images: new InMemoryImageStore() },
			new Set(IMPORT_TOOL_NAMES)
		);
		const result = await tools.entity_propose!.execute!(
			{
				localId: 'e1',
				type: 'character',
				name: 'Aldric',
				aliases: [],
				summary: 'Guards the gate.',
				sourceRef: { documentId: 'doc-1' },
				evidenceSpan: { start: 0, end },
				images: []
			},
			{ toolCallId: 'call-1', messages: [], context: {} }
		);
		return { result, proposed: ctx.pending.length };
	}

	it('refuses a span past the end, saying how long the document is', async () => {
		const { result, proposed } = await propose({ 'notes.md': PAGE }, 1110);
		expect(result).toMatchObject({
			ok: false,
			error: expect.stringContaining(`${PAGE.length} characters`)
		});
		expect(proposed).toBe(0);
	});

	it('takes a span inside the document', async () => {
		expect((await propose({ 'notes.md': PAGE }, PAGE.length)).proposed).toBe(1);
	});

	it('takes any span of a page that has no text, read from its picture', async () => {
		expect((await propose({ 'notes.md': '' }, 40)).proposed).toBe(1);
	});
});

describe('source_read gives a model no passage kept from players (LOR-1988)', () => {
	const files = {
		'notes.md': 'Sells rope.\n\n:::secret\nPoisoned the well.\n:::\n',
		'private.md': '---\nvisibility: gm_only\n---\n\nThe baron pays her.\n'
	};

	async function read(document: string, path: string): Promise<string> {
		const tools = createImportTools(
			createDocumentRunContext('job-1', 'doc-1', document),
			{ sources: new InMemorySourceReader({ files }), images: new InMemoryImageStore() },
			new Set(IMPORT_TOOL_NAMES)
		);
		const result = (await tools.source_read!.execute!(
			{ path },
			{ toolCallId: 'call-1', messages: [], context: {} }
		)) as { content: string };
		return result.content;
	}

	it('blanks the hidden blocks of a note, its own or another', async () => {
		expect(await read('notes.md', 'notes.md')).not.toContain('Poisoned');
		expect(await read('private.md', 'notes.md')).not.toContain('Poisoned');
	});

	it('reads a wholly private note only for its own entry, which is the GM’s alone', async () => {
		expect(await read('private.md', 'private.md')).toContain('baron');
		expect(await read('notes.md', 'private.md')).toBe('');
	});
});

describe('a page no model reads stays unread when another page points at it (LOR-2091)', () => {
	const files = { 'notes.md': 'See [[market]].', 'market.md': '| Rope | 1 gp |' };

	async function call(name: 'source_read' | 'source_list', path: string) {
		const ctx = createDocumentRunContext('job-1', 'doc-1', 'notes.md');
		ctx.withheld = new Set(['market.md']);
		const tools = createImportTools(
			ctx,
			{ sources: new InMemorySourceReader({ files }), images: new InMemoryImageStore() },
			new Set(IMPORT_TOOL_NAMES)
		);
		return JSON.stringify(
			await tools[name]!.execute!({ path }, { toolCallId: 'call-1', messages: [], context: {} })
		);
	}

	it('gives its text to no model and lists it nowhere', async () => {
		expect(await call('source_read', 'market.md')).not.toContain('Rope');
		expect(await call('source_list', '')).not.toContain('market.md');
		expect(await call('source_read', 'notes.md')).toContain('[[market]]');
	});
});

describe('the second reading of a document (LOR-1988)', () => {
	async function reading() {
		const ctx = createDocumentRunContext('job-1', 'doc-1', 'notes.md', null, 'Aldric.');
		ctx.hidden = [{ start: 0, end: 1, text: 'x' }];
		const tools = createImportTools(
			ctx,
			{ sources: new InMemorySourceReader({ files: {} }), images: new InMemoryImageStore() },
			new Set(IMPORT_TOOL_NAMES)
		);
		const propose = async (localId: string, name: string) =>
			(await tools.entity_propose!.execute!(
				{
					localId,
					type: 'character',
					name,
					aliases: [],
					summary: `About ${name}.`,
					sourceRef: { documentId: 'doc-1' },
					evidenceSpan: { start: 0, end: 6 },
					images: []
				},
				{ toolCallId: `${localId}-${name}`, messages: [], context: {} }
			)) as { ok: boolean };
		await propose('e1', 'Aldric');
		ctx.readingHidden = true;
		return { ctx, propose };
	}

	it('adds to an open entry under its name, and refuses its id to another', async () => {
		const { ctx, propose } = await reading();
		expect((await propose('e1', 'The Stranger')).ok).toBe(false);
		expect((await propose('e2', 'Aldric')).ok).toBe(true);
		expect((await propose('e3', 'Aldric')).ok).toBe(false);
		expect(
			ctx.pending.map((event) => event.type === 'proposal' && event.proposal.payload)
		).toMatchObject([
			{ localId: 'e1', name: 'Aldric', summary: 'About Aldric.' },
			{ localId: 'e1', summary: '', secret: 'About Aldric.' }
		]);
	});
});

describe('what a model may list and read of an export (LOR-1988)', () => {
	const files = {
		'open.md': 'Sells rope.',
		'the-baron-is-the-killer.md': '---\nvisibility: gm_only\n---\nYes.'
	};

	it('names no file kept from players, save the one it is reading', async () => {
		const list = async (document: string) => {
			const tools = createImportTools(
				createDocumentRunContext('job-1', 'doc-1', document),
				{ sources: new InMemorySourceReader({ files }), images: new InMemoryImageStore() },
				new Set(IMPORT_TOOL_NAMES)
			);
			const result = (await tools.source_list!.execute!(
				{ path: '' },
				{ toolCallId: 'call-1', messages: [], context: {} }
			)) as { entries: { path: string }[] };
			return result.entries.map((entry) => entry.path);
		};
		expect(await list('open.md')).toEqual(['open.md']);
		expect(await list('the-baron-is-the-killer.md')).toHaveLength(2);
	});
});

describe('the ties a reading is offered (LOR-2181)', () => {
	function described(language: 'it' | 'en') {
		const ctx = createDocumentRunContext('job-1', 'doc-1', 'notes.md', language, 'x');
		const tools = createImportTools(
			ctx,
			{
				sources: new InMemorySourceReader({ files: {} }),
				images: new InMemoryImageStore(),
				predicates: [
					{
						key: 'commands',
						label: 'commands',
						inverseLabel: 'commanded by',
						from: ['character'],
						to: ['faction'],
						shipped: true
					}
				]
			},
			new Set(IMPORT_TOOL_NAMES)
		);
		return tools.relation_propose!.description;
	}

	it('words the shipped ties in the language of the document', () => {
		expect(described('it')).toContain('comanda / comandato da');
		expect(described('it')).not.toContain('commanded by');
		expect(described('en')).toContain('commands / commanded by');
	});
});

describe('the name of a tie the reading words itself (LOR-2181)', () => {
	async function tie(label: string, inverseLabel: string) {
		const ctx = createDocumentRunContext('job-1', 'doc-1', 'notes.md', 'it', 'Aldric e Bram.');
		ctx.localIds.add('a').add('b');
		const tools = createImportTools(
			ctx,
			{ sources: new InMemorySourceReader({ files: {} }), images: new InMemoryImageStore() },
			new Set(IMPORT_TOOL_NAMES)
		);
		return tools.relation_propose!.execute!(
			{
				fromLocalId: 'a',
				toLocalId: 'b',
				label,
				inverseLabel,
				cardinality: 'many_to_many',
				sourceRef: { documentId: 'doc-1' },
				evidenceSpan: { start: 0, end: 14 }
			},
			{ toolCallId: 'call-1', messages: [], context: {} }
		);
	}

	it('refuses a sentence, so that the reading words it again', async () => {
		expect(await tie('lanterna spenta su pagamento di', 'paga')).toMatchObject({ ok: false });
		expect(await tie('paga', 'lanterna spenta su pagamento di')).toMatchObject({ ok: false });
		expect(await tie('ha come guardiana', 'guardiana di')).toMatchObject({ ok: true });
	});
});
