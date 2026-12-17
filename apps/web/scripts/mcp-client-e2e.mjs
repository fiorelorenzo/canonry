#!/usr/bin/env node
/**
 * LOR-1315: what a custom connector does against `/mcp`, with the official MCP TypeScript SDK's
 * `Client` standing in for the assistant. It takes the tokens `mcp-oauth-flow.mjs` ended with
 * (`TOKEN_FILE`, written by that script after the whole CIMD authorization-code flow), connects,
 * lists the tools, reads a world, leaves a proposal, and then looks for that proposal where the GM
 * will: the inbox page of the web app, signed in as the GM who approved the connection.
 *
 *   # 1. the server, on its own loopback address, against its own demo database
 *   CIMD_DEV_ROUTES=mcp-client.test=http://127.0.0.1:5315 ORIGIN=http://w1315.localhost:5215 \
 *     BETTER_AUTH_SECRET=any pnpm --filter web dev --host 127.0.0.115 --port 5215 --strictPort
 *   # 2. authorize as a client and keep the tokens (the consent click is a headless Chrome)
 *   MCP_URL=http://w1315.localhost:5215/mcp RESOLVE=w1315.localhost=127.0.0.115 CLIENT_PORT=5315 \
 *     TOKEN_FILE=/tmp/w1315-tokens.json GM_EMAIL=gm@canonry.invalid GM_PASSWORD=... \
 *     PUPPETEER_CORE=$HOME/.local/lib/uishot/node_modules/puppeteer-core \
 *     node apps/web/scripts/mcp-oauth-flow.mjs
 *   # 3. this
 *   MCP_URL=... RESOLVE=... TOKEN_FILE=/tmp/w1315-tokens.json GM_EMAIL=... GM_PASSWORD=... \
 *     node apps/web/scripts/mcp-client-e2e.mjs
 *
 * Environment: `MCP_URL`, `RESOLVE`, `TOKEN_FILE` as above; `GM_EMAIL` and `GM_PASSWORD` sign the
 * GM in for the inbox check (skipped, and said so, without them). Exit status 0 only when every
 * check passed. This is not the real Claude or ChatGPT: it proves the endpoint speaks the protocol
 * to the SDK and that what an assistant files lands in the review queue with its origin.
 */
import { readFileSync } from 'node:fs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMappedFetch, parseHostMap } from './mapped-fetch.mjs';

const MCP_URL = process.env.MCP_URL ?? 'http://w1315.localhost:5215/mcp';
const mappedFetch = createMappedFetch(
	parseHostMap(process.env.RESOLVE ?? 'w1315.localhost=127.0.0.115')
);
const ORIGIN = new URL(MCP_URL).origin;
const tokens = JSON.parse(readFileSync(process.env.TOKEN_FILE ?? '/tmp/w1315-tokens.json', 'utf8'));

let failures = 0;
const say = (message) => console.log(message);
const show = (value) => JSON.stringify(value, null, 2).replace(/^/gm, '    ');
function check(name, ok, detail = '') {
	say(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`);
	if (!ok) failures++;
}
const textOf = (result) =>
	(result.content ?? [])
		.map((block) => (typeof block.text === 'string' ? block.text : ''))
		.join('');

async function main() {
	say(`== no token: ${MCP_URL}`);
	const anonymous = await mappedFetch(MCP_URL, {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
		body: '{}'
	});
	check('401 for a request with no token', anonymous.status === 401, `status ${anonymous.status}`);
	check(
		'the challenge points at the protected resource metadata',
		(anonymous.headers.get('www-authenticate') ?? '').includes('resource_metadata=')
	);

	say('== connect with the token the CIMD flow ended with');
	const client = new Client(
		{ name: 'canonry-e2e-client', version: '1.0.0' },
		{ versionNegotiation: { mode: 'auto' } }
	);
	await client.connect(
		new StreamableHTTPClientTransport(new URL(MCP_URL), {
			fetch: mappedFetch,
			requestInit: { headers: { authorization: `Bearer ${tokens.access_token}` } }
		})
	);
	say(
		`  protocol ${client.getNegotiatedProtocolVersion()}, server ${JSON.stringify(client.getServerVersion())}`
	);
	check('negotiated 2026-07-28', client.getNegotiatedProtocolVersion() === '2026-07-28');

	say('== tools/list');
	const { tools } = await client.listTools();
	say(`  ${tools.map((tool) => tool.name).join(', ')}`);
	check(
		'offers a read tool and a propose tool',
		['get_entry', 'propose_claim'].every((name) => tools.some((tool) => tool.name === name))
	);
	check(
		'every tool but list_universes takes a universe',
		tools
			.filter((tool) => tool.name !== 'list_universes')
			.every((tool) => 'universe' in (tool.inputSchema.properties ?? {}))
	);

	say('== list_universes');
	const universes = await client.callTool({ name: 'list_universes', arguments: {} });
	say(show(universes.structuredContent));
	const granted = universes.structuredContent?.universes ?? [];
	check(
		'reaches exactly the universe the GM ticked',
		granted.length === 1,
		`${granted.length} reached`
	);
	const slug = granted[0]?.slug;

	say('== list_entries, with the universe left out (one is reached, so it is the default)');
	const listed = await client.callTool({
		name: 'list_entries',
		arguments: { nameContains: 'Aldric' }
	});
	say(show(listed.structuredContent));
	const aldric = listed.structuredContent?.entries?.[0];
	check('reads an entry of the world', Boolean(aldric?.slug), aldric?.name);

	say('== get_entry');
	const entry = await client.callTool({ name: 'get_entry', arguments: { entry: aldric.slug } });
	const body = entry.structuredContent?.entry?.body ?? '';
	say(`  ${body.split('\n')[0]}`);
	check('returns the entry text', body.length > 0);
	const sentence = body.split('\n')[0].slice(0, 80);

	say("== search_canon (the semantic leg reads the process's vectors and says what it could do)");
	const found = await client.callTool({
		name: 'search_canon',
		arguments: { query: 'who was dismissed from the watch' }
	});
	say(
		show(found.isError ? textOf(found) : found.structuredContent)
			.split('\n')
			.slice(0, 24)
			.join('\n')
	);
	check(
		'answers, with the status of its semantic leg',
		found.isError !== true && 'coverage' in (found.structuredContent ?? {})
	);

	say('== a universe that was not handed over, named by its slug');
	const elsewhere = await client.callTool({
		name: 'list_entries',
		arguments: { universe: 'not-one-of-mine' }
	});
	say(`  isError=${elsewhere.isError}: ${textOf(elsewhere)}`);
	check('refused', elsewhere.isError === true);

	say('== propose_claim');
	const summary = `E2E ${new Date().toISOString()}: the assistant read this about Aldric.`;
	const proposed = await client.callTool({
		name: 'propose_claim',
		arguments: {
			subject: aldric.slug,
			predicate: 'statement',
			object: { kind: 'literal', value: 'Aldric still drinks at the Gilded Rat.', lang: 'en' },
			summary,
			evidence: [{ type: 'entry', entry: aldric.slug, quote: sentence }]
		}
	});
	say(show(proposed.isError ? textOf(proposed) : proposed.structuredContent));
	const proposalId = proposed.structuredContent?.proposalId ?? proposed.structuredContent?.id;
	check('filed a proposal', proposed.isError !== true && Boolean(proposalId));

	say('== pending_proposals, read back through the same connection');
	const queue = await client.callTool({ name: 'pending_proposals', arguments: {} });
	const mine = (queue.structuredContent?.proposals ?? []).find((p) => p.id === proposalId);
	say(show(mine));
	check(
		'the proposal is pending, with origin mcp:<client>',
		Boolean(mine) && mine.origin.startsWith('mcp:'),
		mine?.origin
	);
	await client.close();

	say('== the review queue in the web app, as the GM');
	if (!process.env.GM_EMAIL || !process.env.GM_PASSWORD) {
		say('  skipped: GM_EMAIL and GM_PASSWORD are not set');
		return;
	}
	const signIn = await mappedFetch(`${ORIGIN}/api/auth/sign-in/email`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: ORIGIN },
		body: JSON.stringify({ email: process.env.GM_EMAIL, password: process.env.GM_PASSWORD })
	});
	const cookie = signIn.headers
		.getSetCookie()
		.map((line) => line.split(';')[0])
		.join('; ');
	check('signed in', signIn.status === 200 && cookie.length > 0, `status ${signIn.status}`);
	const page = await mappedFetch(`${ORIGIN}/w/${slug}/proposals`, { headers: { cookie } });
	const html = await page.text();
	say(`  GET /w/${slug}/proposals -> ${page.status}`);
	check('the inbox page loads', page.status === 200);
	check(
		'it shows the proposal',
		html.includes('Aldric still drinks at the Gilded Rat.') || html.includes(summary)
	);
	const origin = html.match(/From [^<]+ \(MCP\)/)?.[0];
	check('with its origin: From <client> (MCP)', Boolean(origin), origin);
}

try {
	await main();
} catch (error) {
	failures++;
	console.error(error instanceof Error ? (error.stack ?? error.message) : error);
}
say(failures === 0 ? '\nOK: every check passed' : `\nFAILED: ${failures} check(s)`);
process.exitCode = failures === 0 ? 0 : 1;
