/**
 * The AI Gateway every text and embedding call goes through (SPEC.md §11.1).
 *
 * This is **Vercel AI Gateway**, not Cloudflare's. The switch was taken deliberately once the
 * coverage was checked against what this product actually calls: Vercel routes language and
 * embedding models, including `google/gemini-embedding-001`, which is the multilingual model
 * §17's cross-language retrieval promise depends on and which nothing here could construct
 * before. It also charges no markup, and the credits already exist on the account.
 *
 * One path is deliberately **not** behind this gateway, and the exception is narrow and
 * written down rather than discovered: ambient sound goes direct to ElevenLabs, because Vercel's
 * gateway does not carry it. What survives from the old "one place for every call" rule is the part that mattered: every call, gateway or direct,
 * records itself in `model_call` with its real token counts and cost, and a missing credential
 * throws a named error instead of degrading into a silent direct call.
 *
 * Model ids are gateway slugs, `provider/model`, so the per-provider factory table this file
 * used to need for Cloudflare is gone: see composition.ts.
 */
import { createGateway as createVercelGateway, type GatewayProvider } from '@ai-sdk/gateway';

/**
 * The models no provider serves with zero data retention, so asking for it fails the call
 * (probed on 2 January 2027; `docs/models.md`, "keeping nothing, training on nothing"). They are
 * still asked not to train. A model leaves this list when it is replaced or a provider offers
 * retention terms; one that is not on it and has none fails, with the gateway's own error.
 */
const NO_ZERO_RETENTION_PROVIDER: ReadonlySet<string> = new Set([
	// The search index (DeepInfra).
	'alibaba/qwen3-embedding-4b',
	// The order of search results (Voyage).
	'voyage/rerank-2.5'
]);

/** Whether a call to the gateway slug `provider/model` asks for its content not to be kept.
 * What the product says about retention is read from here. */
export function asksZeroRetention(slug: string): boolean {
	return !NO_ZERO_RETENTION_PROVIDER.has(slug);
}

export interface GatewayCredentials {
	/** A Vercel AI Gateway key, `vck_...`. Project-scoped by preference: one key per product,
	 * so revoking one does not take the others down with it. */
	apiKey: string;
	/** Overrides the gateway host. Tests only, and unlike the Cloudflare implementation this
	 * one can honour it, because `@ai-sdk/gateway` exposes a `baseURL` rather than hardcoding
	 * the host inside its request path. */
	baseUrl?: string;
}

export class MissingGatewayEnvError extends Error {
	constructor(public readonly varName: string) {
		super(
			`missing required env var ${varName}: AI Gateway routing cannot start without it. ` +
				`Refusing to fall back to a direct provider call - a silent fallback is what issue #97 ` +
				`exists to prevent, and it would also bill the wrong account.`
		);
		this.name = 'MissingGatewayEnvError';
	}
}

function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
	const value = env[name];
	if (!value) throw new MissingGatewayEnvError(name);
	return value;
}

/**
 * Reads the gateway credential from the environment.
 *
 * `AI_GATEWAY_API_KEY` is the same variable name the Cloudflare implementation used, and that
 * is a trap worth naming: a stale Cloudflare token is a perfectly well-formed string that now
 * authenticates against nothing. A Vercel key starts `vck_`. `AI_GATEWAY_ACCOUNT_ID` and
 * `AI_GATEWAY_NAME` are gone; if a deployment still sets them, they are ignored.
 */
export function readGatewayCredentials(env: NodeJS.ProcessEnv = process.env): GatewayCredentials {
	const apiKey = requireEnv(env, 'AI_GATEWAY_API_KEY');
	const baseUrl = env.AI_GATEWAY_BASE_URL;
	return baseUrl ? { apiKey, baseUrl } : { apiKey };
}

type CallOptions = {
	providerOptions?: Record<string, Record<string, unknown> | undefined> | undefined;
};

/**
 * What every call asks of the gateway: a provider that does not train on the content and does
 * not keep it. The caller's options are kept and these are written over them.
 *
 * A call on a GM's own key is not asked to keep nothing: the gateway skips a key that is not
 * declared zero-retention and answers on ours instead, and only the GM's agreement with the
 * provider can say that of their key. A caller that needs it anyway sets it itself.
 */
function privately(slug: string, providerOptions: CallOptions['providerOptions']) {
	const gateway = providerOptions?.gateway;
	return {
		...providerOptions,
		gateway: {
			...gateway,
			disallowPromptTraining: true,
			...(asksZeroRetention(slug) && !gateway?.byok && { zeroDataRetention: true })
		}
	};
}

const SENDING = ['doGenerate', 'doStream', 'doEmbed', 'doRerank'] as const;

/** `model`, with every method that sends content adding `privately`'s options. */
function guarded<M extends { modelId: string }>(model: M): M {
	const methods = model as unknown as Record<string, (options: CallOptions) => unknown>;
	const out = Object.create(model) as Record<string, unknown>;
	for (const name of SENDING) {
		const send = methods[name];
		if (!send) continue;
		out[name] = (options: CallOptions) =>
			send.call(model, {
				...options,
				providerOptions: privately(model.modelId, options.providerOptions)
			});
	}
	return out as M;
}

/** The kinds of model this product calls. Anything else the gateway offers is not here to be
 * called without the options. */
export type Gateway = Pick<
	GatewayProvider,
	'languageModel' | 'embeddingModel' | 'imageModel' | 'rerankingModel' | 'transcription'
>;

/** Builds the gateway provider, the only way this repository reaches one. Cheap: it holds
 * configuration, not a connection, so callers may construct one per request. */
export function createGateway(credentials: GatewayCredentials = readGatewayCredentials()): Gateway {
	const gateway = createVercelGateway(
		credentials.baseUrl
			? { apiKey: credentials.apiKey, baseURL: credentials.baseUrl }
			: { apiKey: credentials.apiKey }
	);
	return {
		languageModel: (id) => guarded(gateway.languageModel(id)),
		embeddingModel: (id) => guarded(gateway.embeddingModel(id)),
		imageModel: (id) => guarded(gateway.imageModel(id)),
		rerankingModel: (id) => guarded(gateway.rerankingModel(id)),
		transcription: (id) => guarded(gateway.transcription(id))
	};
}

/**
 * Request-scoped bring-your-own-key (issue #90, LOR-1695): merged into `providerOptions` so one
 * call authenticates with a user's own provider credential.
 *
 * Vercel retries a request whose own credential fails on its own keys, billed to our credits,
 * unless the team setting "No Fallback to Vercel Keys" is on; no request option turns it off.
 * `own-key.ts` reads which credential served each call and fails it when it was not the user's.
 * Under Zero Data Retention, own keys not marked ZDR-compliant are skipped.
 */
export function byokProviderOptions(
	provider: string,
	apiKey: string
): { gateway: { byok: Record<string, Array<{ apiKey: string }>> } } {
	return { gateway: { byok: { [provider]: [{ apiKey }] } } };
}
