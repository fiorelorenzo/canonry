/**
 * LOR-2290: every call to a model asks its provider not to keep the content and not to train on
 * it. Read off the wire, against a gateway double that answers every request with an error.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { embedMany, generateImage, generateText, rerank, streamText } from 'ai';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createGateway, type Gateway } from './gateway.js';

const NO_RETENTION_BODY = {
	error: { message: 'No ZDR providers available', type: 'invalid_request_error' }
};

let server: Server;
let gateway: Gateway;
let sent: { providerOptions?: { gateway?: Record<string, unknown> } }[] = [];

beforeAll(async () => {
	server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			sent.push(JSON.parse(body));
			response.writeHead(400, { 'content-type': 'application/json' });
			response.end(JSON.stringify(NO_RETENTION_BODY));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const address = server.address() as { port: number };
	gateway = createGateway({ apiKey: 'test', baseUrl: `http://127.0.0.1:${address.port}` });
});
afterAll(() => {
	server.close();
});
beforeEach(() => {
	sent = [];
});

const BOTH = { disallowPromptTraining: true, zeroDataRetention: true };
const audio = new Uint8Array([0]);

const calls: [string, (providerOptions?: Record<string, Record<string, boolean>>) => unknown][] = [
	[
		'text',
		(providerOptions) =>
			generateText({
				model: gateway.languageModel('openai/x'),
				prompt: 'p',
				maxRetries: 0,
				...(providerOptions && { providerOptions })
			})
	],
	[
		'a stream',
		async (providerOptions) => {
			const result = streamText({
				model: gateway.languageModel('openai/x'),
				prompt: 'p',
				maxRetries: 0,
				onError: () => {},
				...(providerOptions && { providerOptions })
			});
			for await (const part of result.fullStream) if (part.type === 'error') throw part.error;
		}
	],
	[
		'embeddings',
		(providerOptions) =>
			embedMany({
				model: gateway.embeddingModel('openai/x'),
				values: ['p'],
				maxRetries: 0,
				...(providerOptions && { providerOptions })
			})
	],
	[
		'a rerank',
		(providerOptions) =>
			rerank({
				model: gateway.rerankingModel('cohere/x'),
				query: 'q',
				documents: ['a', 'b'],
				maxRetries: 0,
				...(providerOptions && { providerOptions })
			})
	],
	[
		'a picture',
		(providerOptions) =>
			generateImage({
				model: gateway.imageModel('meta/x'),
				prompt: 'p',
				maxRetries: 0,
				...(providerOptions && { providerOptions })
			})
	],
	[
		'a transcription',
		(providerOptions) =>
			gateway.transcription('microsoft/x').doGenerate({
				audio,
				mediaType: 'audio/wav',
				...(providerOptions && { providerOptions })
			})
	]
];

describe('what every call asks of the gateway', () => {
	it.each(calls)('asks for no training and nothing kept: %s', async (_, call) => {
		await expect(async () => call()).rejects.toThrow();
		expect(sent.map((body) => body.providerOptions?.gateway)).toEqual([BOTH]);
	});

	it.each(calls)(
		'a caller cannot switch it off, and a refusal is not sent again: %s',
		async (_, call) => {
			const off = { gateway: { disallowPromptTraining: false, zeroDataRetention: false } };
			await expect(async () => call(off)).rejects.toThrow(/No ZDR providers/);
			expect(sent.map((body) => body.providerOptions?.gateway)).toEqual([BOTH]);
		}
	);

	it('asks only for no training where no provider can keep nothing', async () => {
		await expect(
			embedMany({
				model: gateway.embeddingModel('alibaba/qwen3-embedding-4b'),
				values: ['p'],
				maxRetries: 0
			})
		).rejects.toThrow();
		expect(sent[0]!.providerOptions?.gateway).toEqual({ disallowPromptTraining: true });
	});

	it('does not ask a GM key to be zero-retention, which would send the call on ours', async () => {
		const byok = { anthropic: [{ apiKey: 'sk-ant-user' }] };
		await expect(
			generateText({
				model: gateway.languageModel('anthropic/x'),
				prompt: 'p',
				maxRetries: 0,
				providerOptions: { gateway: { byok } }
			})
		).rejects.toThrow();
		expect(sent[0]!.providerOptions?.gateway).toEqual({ disallowPromptTraining: true, byok });
	});
});

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function sources(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			return ['node_modules', 'i18n', 'test'].includes(entry.name) ? [] : sources(path);
		}
		return /\.(ts|js)$/.test(entry.name) && !/\.test\.|\.generated\./.test(entry.name)
			? [path]
			: [];
	});
}

/** What ships: the apps and the packages, not the benchmarks and the eval harness. */
const workspaces = ['apps', 'packages'].flatMap((group) =>
	readdirSync(join(ROOT, group))
		.filter((name) => name !== 'bench' && name !== 'eval')
		.map((name) => join(ROOT, group, name))
);
const shipped = workspaces.flatMap((workspace) =>
	['src', 'server', 'scripts'].flatMap((folder) => {
		try {
			return sources(join(workspace, folder));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
			throw error;
		}
	})
);

describe('the ways out', () => {
	it('reach the gateway through createGateway alone', () => {
		// `ai` exports a ready-made `gateway`, and any other AI SDK provider is a way round.
		const bypass =
			/import\s*\{[^}]*\b(gateway|createGateway)\b[^}]*\}\s*from\s*['"]ai['"]|from\s*['"]@ai-sdk\/(?!gateway['"]|provider['"]|mcp['"])|\bmodel:\s*['"`][a-z]+\/[a-z]/;
		const offenders = shipped.filter((path) => {
			const source = readFileSync(path, 'utf8');
			if (relative(ROOT, path) === 'packages/ai/src/gateway.ts') return false;
			return bypass.test(source) || /from\s*['"]@ai-sdk\/gateway['"]/.test(source);
		});
		expect(offenders.map((path) => relative(ROOT, path))).toEqual([]);
	});

	it('name no outside host this list does not know', () => {
		// A new one is a new company that may see something: add it here with what it gets, and
		// say it on the privacy page first. The gateway's own host is inside its SDK.
		const known = new Map([
			['api.elevenlabs.io', 'the words describing a sound'],
			['huggingface.co', 'nothing of ours: the sound worker downloads its pinned weights'],
			['api.resend.com', 'addresses and account mail'],
			['api.stripe.com', 'billing, no campaign content'],
			// Not calls: pages this product links to, and addresses that stand for none.
			['canonry.io', 'our own'],
			['app.canonry.io', 'our own'],
			['github.com', 'a link'],
			['link.com', 'a link'],
			['support.link.com', 'a link'],
			['support.claude.com', 'a link'],
			['help.openai.com', 'a link'],
			['developers.openai.com', 'a link']
		]);
		const local = /^(localhost|127\.0\.0\.1)$|\.(invalid|example)$|(^|\.)example\.com\.?$/;
		const unknown = shipped.flatMap((path) =>
			readFileSync(path, 'utf8')
				.split('\n')
				.filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
				.flatMap((line) => [...line.matchAll(/\b(?:https?|wss?):\/\/([a-zA-Z0-9.-]+)/g)])
				.map((match) => match[1]!)
				.filter((host) => !known.has(host) && !local.test(host))
				.map((host) => `${host} in ${relative(ROOT, path)}`)
		);
		expect(unknown).toEqual([]);
	});
});
