/**
 * LOR-2090: keeps the search index agreeing with the rules pages. A page is written by a request
 * or an import, neither of which waits for an embedding, so this asks on a timer which pages the
 * index does not hold the current text of and indexes them: new ones, edited ones, those written
 * while no embedding model was configured and, after a model change, all of them. Embedding is
 * search, not generation, so it runs with AI off, as an entry's does.
 */
import { createEmbeddingModel, ModelNotConfiguredError, resolveModel } from '@canonry/ai';
import { rulesPagesToIndex, type Db } from '@canonry/db';
import {
	createGatewayEmbedder,
	heuristicExtractor,
	indexRulesPage,
	resolveOwnCanon,
	type EmbeddingModelFactory
} from '@canonry/indexing';
import { embeddingModelKey } from '@canonry/vector';
import { db } from '#lib/server/db.ts';

const INTERVAL_MS = 15_000;
const PAGES_PER_SWEEP = 20;
/** A page that failed waits this long, doubled for every failure after, at most an hour. */
const RETRY_MS = 60_000;
const RETRY_MAX_MS = 60 * 60_000;

export interface RulesIndexerOptions {
	db: Db;
	embeddingModelFactory: EmbeddingModelFactory;
	/** Only these universes' pages: a test's own. */
	only?: string[];
	now?: () => number;
}

export function createRulesIndexer(options: RulesIndexerOptions) {
	const { db: conn, now = Date.now } = options;
	const failed = new Map<string, { times: number; until: number }>();
	let timer: ReturnType<typeof setInterval> | undefined;
	let running: Promise<number> | undefined;

	/** Indexes what is owed, and answers how many pages it wrote. */
	async function pass(): Promise<number> {
		let model;
		try {
			model = await resolveModel(conn, 'embedding');
		} catch (err) {
			if (!(err instanceof ModelNotConfiguredError)) throw err;
			return 0;
		}
		const waiting = [...failed].filter(([, f]) => f.until > now()).map(([id]) => id);
		const due = await rulesPagesToIndex(conn, embeddingModelKey(model), {
			limit: PAGES_PER_SWEEP,
			except: waiting,
			only: options.only
		});
		let written = 0;
		for (const page of due) {
			try {
				const canon = await resolveOwnCanon(conn, page.universeId, model);
				const embedder = createGatewayEmbedder({
					db: conn,
					model: { ...model, model: options.embeddingModelFactory(model) },
					userId: page.ownerUserId,
					universeId: page.universeId,
					operation: 'index.embed'
				});
				const result = await indexRulesPage(
					{ db: conn, extractor: heuristicExtractor, embedder },
					{ ...canon, universeId: page.universeId, pageId: page.id }
				);
				failed.delete(page.id);
				if (result) written++;
			} catch (err) {
				const times = (failed.get(page.id)?.times ?? 0) + 1;
				failed.set(page.id, {
					times,
					until: now() + Math.min(RETRY_MS * 2 ** (times - 1), RETRY_MAX_MS)
				});
				console.warn(
					JSON.stringify({
						event: 'rules_page_index_failed',
						universeId: page.universeId,
						pageId: page.id,
						error: err instanceof Error ? err.name : 'UnknownError'
					})
				);
			}
		}
		return written;
	}

	/** One pass at a time: a slow gateway must not pile them up. */
	function sweep(): Promise<number> {
		running ??= pass().finally(() => (running = undefined));
		return running;
	}

	return {
		sweep,
		start(intervalMs: number = INTERVAL_MS): void {
			timer ??= setInterval(() => {
				sweep().catch((err) => console.error('rules index sweep failed', err));
			}, intervalMs);
			timer.unref?.();
		},
		stop(): void {
			clearInterval(timer);
			timer = undefined;
		}
	};
}

let indexer: ReturnType<typeof createRulesIndexer> | undefined;

/** Starts this process's sweep, once. Never under vitest, for the reason
 * `startCanonSaveJobWorker` gives. */
export function startRulesIndexer(): void {
	if (process.env.VITEST || indexer) return;
	indexer = createRulesIndexer({
		db: db(),
		embeddingModelFactory: (resolved) => createEmbeddingModel(resolved.provider, resolved.modelId)
	});
	indexer.start();
}
