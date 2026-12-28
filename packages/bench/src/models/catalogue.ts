/**
 * The gateway's own model list, which is the only honest source for what a model costs and
 * what it can do. Vercel AI Gateway serves it at `GET /v1/models` with per-token prices in
 * USD, so a price written into `model_config.params` is a copy of this at a moment in time
 * and not a number somebody remembered.
 *
 * Cached on disk because it is a few hundred kilobytes and a benchmark run reads it dozens
 * of times, never because it is expensive to fetch.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { toEur } from '@canonry/ai';
import { dataDir, loadEnv, requireEnv } from '../env.js';

export interface CatalogueModel {
	/** `provider/model`, the slug `@ai-sdk/gateway` addresses. */
	id: string;
	name: string;
	type: 'language' | 'embedding' | 'image' | 'video' | 'speech' | 'transcription' | string;
	contextWindow: number | null;
	maxOutputTokens: number | null;
	inputModalities: string[];
	outputModalities: string[];
	supportedParameters: string[];
	tags: string[];
	/** USD per token, exactly as served. Multiply by 1e6 for the per-million figure everyone
	 * quotes. Null when the gateway does not price that direction, which happens for a few
	 * free and preview models. */
	usdPerInputToken: number | null;
	usdPerOutputToken: number | null;
	/** The dearest rates by prompt size, ascending by `min`: some models bill a long prompt at a
	 * multiple of the list price, and writing the prompt cache costs more than reading fresh. */
	tiers: { min: number; inputUsd: number; outputUsd: number }[];
}

export interface Catalogue {
	fetchedAt: string;
	models: CatalogueModel[];
}

/**
 * EUR figures below cross through `@canonry/ai`'s `toEur`, the one place issue #132 put
 * the dated FX rate - not a second copy of it here. `setActiveModel` (factory.ts) no
 * longer needs these at all: it writes `model_config.params` in the gateway's native USD
 * with `currency: 'USD'` and lets `computeCost` convert at read time, the same as every
 * other price in the product. `eurPerInputMTok`/`eurPerOutputMTok` below stay EUR-named on
 * purpose - they are this report's own display figures, computed fresh every time, never
 * persisted to a jsonb column under a name that could outlive what produced them.
 */

const GATEWAY_MODELS_URL = 'https://ai-gateway.vercel.sh/v1/models';
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function cachePath(): string {
	return path.join(dataDir, 'gateway-models.json');
}

interface RawModel {
	id?: unknown;
	name?: unknown;
	type?: unknown;
	context_window?: unknown;
	max_tokens?: unknown;
	tags?: unknown;
	supported_parameters?: unknown;
	modalities?: { input?: unknown; output?: unknown };
	pricing?: {
		input?: unknown;
		output?: unknown;
		input_cache_write?: unknown;
		input_tiers?: unknown;
		output_tiers?: unknown;
		input_cache_write_tiers?: unknown;
	};
}

function asStringArray(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function asPrice(value: unknown): number | null {
	if (typeof value === 'number') return value;
	if (typeof value !== 'string') return null;
	const parsed = Number.parseFloat(value);
	return Number.isFinite(parsed) ? parsed : null;
}

interface RawTier {
	cost?: unknown;
	min?: unknown;
}

function tiersOf(pricing: RawModel['pricing']): CatalogueModel['tiers'] {
	const list = (tiers: unknown, flat: unknown): { min: number; cost: number }[] => {
		const given = Array.isArray(tiers) ? (tiers as RawTier[]) : [{ cost: flat, min: 0 }];
		return given.flatMap((t) => {
			const cost = asPrice(t.cost);
			return cost === null ? [] : [{ min: Number(t.min ?? 0), cost }];
		});
	};
	const input = list(pricing?.input_tiers, pricing?.input);
	const write = list(pricing?.input_cache_write_tiers, pricing?.input_cache_write);
	const output = list(pricing?.output_tiers, pricing?.output);
	const at = (tiers: typeof input, size: number) =>
		tiers.filter((t) => t.min <= size).reduce((cost, t) => Math.max(cost, t.cost), 0);
	const sizes = [...new Set([...input, ...write, ...output].map((t) => t.min))].sort(
		(a, b) => a - b
	);
	return input.length === 0
		? []
		: sizes.map((min) => ({
				min,
				inputUsd: Math.max(at(input, min), at(write, min)),
				outputUsd: at(output, min)
			}));
}

function normalise(raw: RawModel): CatalogueModel | null {
	if (typeof raw.id !== 'string' || typeof raw.type !== 'string') return null;
	return {
		id: raw.id,
		name: typeof raw.name === 'string' ? raw.name : raw.id,
		type: raw.type,
		contextWindow: typeof raw.context_window === 'number' ? raw.context_window : null,
		maxOutputTokens: typeof raw.max_tokens === 'number' ? raw.max_tokens : null,
		inputModalities: asStringArray(raw.modalities?.input),
		outputModalities: asStringArray(raw.modalities?.output),
		supportedParameters: asStringArray(raw.supported_parameters),
		tags: asStringArray(raw.tags),
		usdPerInputToken: asPrice(raw.pricing?.input),
		usdPerOutputToken: asPrice(raw.pricing?.output),
		tiers: tiersOf(raw.pricing)
	};
}

export async function loadCatalogue(options: { refresh?: boolean } = {}): Promise<Catalogue> {
	loadEnv();
	const file = cachePath();
	if (!options.refresh) {
		try {
			const age = Date.now() - statSync(file).mtimeMs;
			if (age < CACHE_MAX_AGE_MS) {
				const cached = JSON.parse(readFileSync(file, 'utf8')) as Catalogue;
				// A copy written before the tiers were kept would price a long prompt too low.
				if (cached.models[0]?.tiers) return cached;
			}
		} catch {
			// No cache yet, or an unreadable one. Fetch.
		}
	}

	const response = await fetch(GATEWAY_MODELS_URL, {
		headers: { Authorization: `Bearer ${requireEnv('AI_GATEWAY_API_KEY')}` }
	});
	if (!response.ok) {
		throw new Error(`gateway model list refused: ${response.status} ${response.statusText}`);
	}
	const body = (await response.json()) as { data?: unknown };
	const rows = Array.isArray(body.data) ? body.data : [];
	const models: CatalogueModel[] = [];
	for (const row of rows) {
		const model = normalise(row as RawModel);
		if (model) models.push(model);
	}
	models.sort((a, b) => a.id.localeCompare(b.id));

	const catalogue: Catalogue = { fetchedAt: new Date().toISOString(), models };
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, JSON.stringify(catalogue, null, '\t'));
	return catalogue;
}

export interface ModelPrices {
	usdPerInputMTok: number;
	usdPerOutputMTok: number;
	eurPerInputMTok: number;
	eurPerOutputMTok: number;
}

/**
 * Prices for one slug, in both currencies, rounded the way this package's own report
 * displays them. `model_config.params` no longer stores a pre-converted EUR figure
 * (issue #132) - `setActiveModel` writes `usdPerInputMTok`/`usdPerOutputMTok` verbatim
 * with `currency: 'USD'`, and `computeCost` converts at read time. Throws on an unpriced
 * model rather than defaulting to zero: a benchmark whose cost column silently reads
 * 0.00 for one row is worse than one that stops.
 */
export function pricesFor(catalogue: Catalogue, slug: string): ModelPrices {
	const model = catalogue.models.find((m) => m.id === slug.split('@')[0]);
	if (!model) throw new Error(`${slug} is not in the gateway catalogue`);
	if (model.usdPerInputToken === null || model.usdPerOutputToken === null) {
		throw new Error(`${slug} carries no price in the gateway catalogue`);
	}
	const usdPerInputMTok = model.usdPerInputToken * 1e6;
	const usdPerOutputMTok = model.usdPerOutputToken * 1e6;
	return {
		usdPerInputMTok,
		usdPerOutputMTok,
		eurPerInputMTok: Number(toEur(usdPerInputMTok, 'USD').toFixed(4)),
		eurPerOutputMTok: Number(toEur(usdPerOutputMTok, 'USD').toFixed(4))
	};
}

export function findModel(catalogue: Catalogue, slug: string): CatalogueModel {
	const model = catalogue.models.find((m) => m.id === slug.split('@')[0]);
	if (!model) throw new Error(`${slug} is not in the gateway catalogue`);
	return model;
}
