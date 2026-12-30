/**
 * LOR-1244: the eight tools of the import loop (SPEC.md §6.3), defined once here and served to the
 * model by `./adapters/ai-sdk.ts`, under `import:job`. No connected assistant can hold that scope
 * (it is not one of `MCP_SCOPES`, and `registerMcpTools` refuses the definitions), and none of
 * these is in `ALL_TOOLS`.
 *
 * A definition is what the model is shown. What a call does belongs to the loop (`@canonry/import`),
 * which hands it in as the context (`ImportToolHost`): the job's export, the image store, the
 * document's own state and the loop guard stay there, and nothing here knows which driver runs it
 * (SPEC.md §11.2).
 *
 * Every property of every input is required, with no `.default()` or `.optional()` (issue #269):
 * OpenAI's structured output refuses a schema otherwise. The model passes `[]` or `''`.
 */
import { SHIPPED_ENTITY_KIND_KEYS, isShippedEntityKind } from '@canonry/db/schema';
import { LOCALES, RELATION_TYPE_CATALOGUE, type Locale } from '@canonry/lang';
import { z } from 'zod';
import { IMPORT_SCOPE, defineTool, type AnyToolDefinition, type ToolAnnotations } from '../tool.js';

/** The tool surface of SPEC.md §6.3, verbatim. Every playbook's `## Tools` section is validated
 * against this list. There is deliberately no tool here that writes an entity, no raw SQL, no
 * arbitrary fetch, no shell: the blast radius of a confused or manipulated model is a batch of bad
 * proposals a human then rejects. */
export const IMPORT_TOOL_NAMES = [
	'source_list',
	'source_read',
	'page_image',
	'image_store',
	'entity_propose',
	'relation_propose',
	'checkpoint',
	'job_finish'
] as const;

export type ImportToolName = (typeof IMPORT_TOOL_NAMES)[number];

/** One kind of entry the job's universe has: the shipped six and any of the GM's own
 * (`entity_kind`, LOR-1230). A plain shape, so the driver seam stays free of database types. */
export interface ImportEntityKind {
	key: string;
	label: string;
	/** The key of the kind this one sits under; null for a shipped root. */
	parentKey: string | null;
}

/** One tie between two entries the job's universe already names: the shipped ones and any of
 * the GM's own (`relation_type`), read "from `label` to". */
export interface ImportPredicate {
	key: string;
	label: string;
	inverseLabel: string;
	from: readonly string[];
	to: readonly string[];
	/** One of the shipped catalogue, not the world's own. */
	shipped: boolean;
}

/** What a shipped predicate covers beyond its own word, so that a text which says it otherwise
 * still lands on it (LOR-1982). */
const COVERS: Record<string, string> = {
	ally_of: 'on the same side, friends or working together',
	appointed: 'gave them a post or a rank',
	commands: 'leads or heads them, is their superior',
	employs: 'whoever works for or collects for another is employed by them',
	located_in: 'is, lives, works or happens in a place',
	member_of: 'belongs to a group, whatever their role in it',
	owns: 'holds or keeps a thing or a place',
	parent_of: 'mother or father',
	part_of: 'a place inside a place, a group inside a group',
	protects: 'guards or shields them'
};

/** Universe predicates listed to the model at most, beside the shipped ones, the first of the
 * caller's order: a world of many imports can hold hundreds, and each call pays for the list. */
const LISTED_OWN_PREDICATES = 40;

/** A shipped tie in the words of the document's language, or in both where it is not known. */
function shippedWords(p: ImportPredicate, language: Locale | null): string {
	return (language ? [language] : LOCALES)
		.map((locale) => {
			const words = RELATION_TYPE_CATALOGUE[locale][p.key] ?? p;
			return `${words.label} / ${words.inverseLabel}`;
		})
		.join(', or ');
}

/** What `relation_propose` says of itself: which ties the world already names, the shipped ones
 * in the document's language (LOR-2181: listed in English beside "write labels in the document's
 * language", an Italian page got a word of its own for a tie the list had). */
function relationDescription(
	predicates: readonly ImportPredicate[] | undefined,
	language: Locale | null
): string {
	const base = 'Emit a candidate relation between two entities already proposed in this document.';
	if (!predicates?.length) return base;
	const shipped = predicates.filter((p) => p.shipped);
	const own = predicates.filter((p) => !p.shipped).slice(0, LISTED_OWN_PREDICATES);
	const lines = [...shipped, ...own].map((p) => {
		// A predicate of the world's own may carry a shipped key and mean something else.
		const covers = p.shipped ? COVERS[p.key] : undefined;
		const words = p.shipped ? shippedWords(p, language) : `${p.label} / ${p.inverseLabel}`;
		return (
			`- ${words} (${p.from.join(', ')} to ${p.to.join(', ')})` + (covers ? `: ${covers}` : '')
		);
	});
	const examples = language === 'it' ? 'nato a, ex membro di' : 'born in, former member of';
	return (
		`${base} This world already names these ties, each read "from, label, to", or "to, inverse ` +
		`label, from":\n${lines.join('\n')}\nUse one of these labels, written as it is here, when ` +
		'the tie holds now and is a case of it, whatever words the text uses: a tavern somebody ' +
		'keeps is one they own. Each says how things stand today, so where somebody was born or ' +
		'grew up, and a tie that has ended or is told as former (once served, was expelled, used ' +
		`to own), is none of them: give it a label of your own that says so (${examples}), as for ` +
		'any tie none of them covers, or propose nothing. A tie of your own that you have already ' +
		'named, here or in the list, keeps that name from whichever end you tell it, and is at most ' +
		'four words. A mere mention is not a tie.'
	);
}

const SPAN = z
	.object({ start: z.number().int().nonnegative(), end: z.number().int().positive() })
	.strict()
	.refine((span) => span.end > span.start, {
		message: 'evidenceSpan.end must be greater than evidenceSpan.start'
	});

/** A PDF is cited by page and words, so nothing reads these offsets: a model sends `0, 0`, and a
 * check on them would cost the proposal (LOR-2183). */
const UNUSED_SPAN = z.object({ start: z.number().int(), end: z.number().int() }).strict();

/** The model's one assertion of provenance. The path of the document is the loop's to fill in
 * (issue #186): a parameter the loop already knows is one the model can only get wrong. */
const SOURCE_REF = z.object({ documentId: z.string().min(1) }).strict();

/** `type` is limited to the keys of the universe's own catalogue. With no list it is exactly the
 * six shipped kinds. A GM's own kind is named in the description with the kind it sits under, so
 * the model can prefer "tavern" for a tavern and still fall back on "place". */
function entityProposeInput(kinds: readonly ImportEntityKind[] | undefined, paged: boolean) {
	const list: readonly ImportEntityKind[] =
		kinds ?? SHIPPED_ENTITY_KIND_KEYS.map((key) => ({ key, label: key, parentKey: null }));
	const [first, ...rest] = list.map((kind) => kind.key);
	if (first === undefined) throw new Error('import tools: the universe has no entity kinds');
	const own = list.filter((kind) => kind.parentKey !== null && !isShippedEntityKind(kind.key));
	const type = z.enum([first, ...rest]);
	return z
		.object({
			localId: z.string().min(1).max(64),
			type:
				own.length === 0
					? type
					: type.describe(
							`The most specific kind that fits. This world also has: ${own
								.map((kind) => `${kind.key} (${kind.label}, a kind of ${kind.parentKey})`)
								.join('; ')}.`
						),
			name: z.string().min(1).max(200),
			aliases: z.array(z.string().min(1).max(200)).max(20),
			summary: z.string().min(1).max(4000),
			sourceRef: SOURCE_REF,
			evidenceSpan: paged ? UNUSED_SPAN : SPAN,
			...citedFields(paged),
			images: z.array(z.string().min(1).max(200)).max(20)
		})
		.strict();
}

/** What a proposal from a PDF rests on (guardrail 3): a model cannot count offsets into a text,
 * and a picture of a page has none, so it names the page and copies the words. Asked only of a
 * document that has pages. */
const CITED = {
	page: z.number().int().nonnegative().describe('The number of the page that says this.'),
	quote: z
		.string()
		.max(600)
		.describe(
			'One or two sentences of that page that say this, copied word for word from its text ' +
				'or its picture.'
		)
};

/** A small model writes `"many_to_one,"` now and then, which cost the tie and told the GM the
 * import had lost a call (LOR-2183). */
const CARDINALITY = z.preprocess(
	(value) => (typeof value === 'string' ? value.replace(/[\s,]+$/, '') : value),
	z.enum(['one_to_one', 'one_to_many', 'many_to_one', 'many_to_many'])
);

/** Typed as nothing: `ImportToolInput` says the two are there or not. */
const citedFields = (paged: boolean): object => (paged ? CITED : {});

function relationProposeInput(paged: boolean) {
	return z
		.object({
			fromLocalId: z.string().min(1).max(64),
			toLocalId: z.string().min(1).max(64),
			label: z.string().min(1).max(200),
			inverseLabel: z.string().min(1).max(200),
			cardinality: CARDINALITY,
			sourceRef: SOURCE_REF,
			evidenceSpan: paged ? UNUSED_SPAN : SPAN,
			...citedFields(paged)
		})
		.strict()
		.refine((r) => r.fromLocalId !== r.toLocalId, {
			message: 'a relation cannot join an entity to itself'
		});
}

const INPUTS = {
	source_list: z.object({ path: z.string().max(500) }).strict(),
	source_read: z.object({ path: z.string().min(1).max(500) }).strict(),
	page_image: z
		.object({ path: z.string().min(1).max(500), page: z.number().int().positive() })
		.strict(),
	image_store: z.object({ path: z.string().min(1).max(500) }).strict(),
	checkpoint: z.object({ note: z.string().max(500) }).strict(),
	job_finish: z
		.object({ outcome: z.enum(['completed', 'skipped']), summary: z.string().max(1000) })
		.strict()
};

/** What any call may answer instead of its result: it could not be done, or the loop guard has
 * seen it too many times. */
const REFUSED = z.object({ ok: z.literal(false), error: z.string() });
const result = <Shape extends z.ZodRawShape>(shape: Shape) =>
	z.union([z.object({ ok: z.literal(true), ...shape }), REFUSED]);

const OUTPUTS = {
	source_list: result({
		entries: z.array(
			z.object({
				path: z.string(),
				kind: z.enum(['file', 'directory']),
				sizeBytes: z.number().optional()
			})
		)
	}),
	source_read: result({ content: z.string(), truncated: z.boolean() }),
	page_image: result({
		mimeType: z.string(),
		base64: z.string(),
		width: z.number(),
		height: z.number()
	}),
	image_store: result({ assetId: z.string() }),
	entity_propose: result({ localId: z.string() }),
	relation_propose: result({}),
	checkpoint: result({}),
	job_finish: result({ entityCount: z.number(), relationCount: z.number() })
};

type Inputs = typeof INPUTS & {
	entity_propose: ReturnType<typeof entityProposeInput>;
	relation_propose: ReturnType<typeof relationProposeInput>;
};
type Cited = { page?: number; quote?: string };
export type ImportToolInput<Name extends ImportToolName> = z.output<Inputs[Name]> &
	(Name extends 'entity_propose' | 'relation_propose' ? Cited : unknown);
export type ImportToolOutput<Name extends ImportToolName> = z.output<(typeof OUTPUTS)[Name]>;

/** What the import loop does for each of its calls, for one document of one job. */
export type ImportToolHost = {
	[Name in ImportToolName]: (input: ImportToolInput<Name>) => Promise<ImportToolOutput<Name>>;
};

const READS: ToolAnnotations = {
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: false
};
const ADDS: ToolAnnotations = { ...READS, readOnlyHint: false, idempotentHint: false };

/** The eight definitions, in `IMPORT_TOOL_NAMES` order, for a universe with these kinds (the
 * shipped six when absent). */
export function createImportToolDefinitions(
	kinds?: readonly ImportEntityKind[],
	predicates?: readonly ImportPredicate[],
	language: Locale | null = null,
	/** Whether the document has pages, which its proposals then cite. */
	paged = false
): AnyToolDefinition<ImportToolHost, typeof IMPORT_SCOPE>[] {
	const scope = IMPORT_SCOPE;
	return [
		defineTool({
			name: 'source_list',
			title: 'List the export',
			description: "List files under a path in this job's unpacked export.",
			inputSchema: INPUTS.source_list,
			outputSchema: OUTPUTS.source_list,
			annotations: READS,
			scope,
			run: (host: ImportToolHost, input) => host.source_list(input)
		}),
		defineTool({
			name: 'source_read',
			title: 'Read a file',
			description: "Read one file's text by path from this job's unpacked export.",
			inputSchema: INPUTS.source_read,
			outputSchema: OUTPUTS.source_read,
			annotations: READS,
			scope,
			run: (host: ImportToolHost, input) => host.source_read(input)
		}),
		defineTool({
			name: 'page_image',
			title: 'Look at a page',
			description:
				'Render one page of a PDF to an image so a scanned page can be looked at directly.',
			inputSchema: INPUTS.page_image,
			outputSchema: OUTPUTS.page_image,
			annotations: READS,
			scope,
			run: (host: ImportToolHost, input) => host.page_image(input)
		}),
		defineTool({
			name: 'image_store',
			title: 'Store an image',
			description: 'Store an image found in the export by path and get back an asset id to attach.',
			inputSchema: INPUTS.image_store,
			outputSchema: OUTPUTS.image_store,
			annotations: ADDS,
			scope,
			run: (host: ImportToolHost, input) => host.image_store(input)
		}),
		defineTool({
			name: 'entity_propose',
			title: 'Propose an entry',
			description:
				'Emit a candidate entity, with the source reference and evidence span that produced it.',
			inputSchema: entityProposeInput(kinds, paged),
			outputSchema: OUTPUTS.entity_propose,
			annotations: ADDS,
			scope,
			run: (host: ImportToolHost, input) => host.entity_propose(input)
		}),
		defineTool({
			name: 'relation_propose',
			title: 'Propose a relation',
			description: relationDescription(predicates, language),
			inputSchema: relationProposeInput(paged),
			outputSchema: OUTPUTS.relation_propose,
			annotations: ADDS,
			scope,
			run: (host: ImportToolHost, input) => host.relation_propose(input)
		}),
		defineTool({
			name: 'checkpoint',
			title: 'Record progress',
			description: 'Record progress on this document so a resumed run does not redo finished work.',
			inputSchema: INPUTS.checkpoint,
			outputSchema: OUTPUTS.checkpoint,
			annotations: ADDS,
			scope,
			run: (host: ImportToolHost, input) => host.checkpoint(input)
		}),
		defineTool({
			name: 'job_finish',
			title: 'Close the document',
			description: 'Close out this document. Counts are computed by the loop, not reported by you.',
			inputSchema: INPUTS.job_finish,
			outputSchema: OUTPUTS.job_finish,
			annotations: { ...ADDS, idempotentHint: true },
			scope,
			run: (host: ImportToolHost, input) => host.job_finish(input)
		})
	];
}
