#!/usr/bin/env node
/**
 * LOR-1246: runs the MCP authorization flow against a running Canonry dev server, with the
 * official MCP TypeScript SDK's client auth helpers (`@modelcontextprotocol/client`, `auth()`)
 * doing everything a real MCP client does: discover the protected resource metadata, discover
 * the authorization server, identify itself with a Client ID Metadata Document, build the PKCE
 * authorization request with the RFC 8707 `resource`, exchange the code and keep the tokens.
 * The one human step, signing in and clicking Allow on the consent page, is driven in a
 * headless Chrome so the whole run is unattended.
 *
 *   CIMD_DEV_ROUTES=mcp-client.test=http://127.0.0.1:5346 ORIGIN=http://127.0.0.46:5246 \
 *     pnpm --filter web dev --host 127.0.0.46 --port 5246 --strictPort      # the server
 *   GM_EMAIL=gm@canonry.invalid GM_PASSWORD=... UNIVERSES='Valdoria Reach' \
 *     PUPPETEER_CORE=$HOME/.local/lib/uishot/node_modules/puppeteer-core \
 *     node apps/web/scripts/mcp-oauth-flow.mjs
 *
 * The client's `client_id` is `https://mcp-client.test/client.json`. A client under
 * development has no public HTTPS address, so the server's `CIMD_DEV_ROUTES` answers that
 * `.test` host from this script's own server on 127.0.0.1:5346 (the one seam in the metadata
 * transport; see `src/lib/server/mcp/cimd-transport.ts`). Everything else is the real thing.
 *
 * Environment (all optional but the credentials):
 *   MCP_URL          the protected resource, default http://w1246.localhost:5246/mcp
 *   RESOLVE          host=ip pairs for names the script, the SDK and Chrome should reach at
 *                    another address, default w1246.localhost=127.0.0.46. The SDK refuses a token
 *                    endpoint that is not https unless it is on localhost or 127.0.0.1, and the
 *                    dev server of this worktree is on 127.0.0.46, so it is served as a
 *                    `*.localhost` name that only this script resolves.
 *   GM_EMAIL, GM_PASSWORD   the account that signs in and approves
 *   UNIVERSES        comma list of universe names to tick on the consent page (default: the first)
 *   SCOPES           comma list of scopes to leave ticked (default: all that were asked for)
 *   PUPPETEER_CORE   path of a `puppeteer-core` install (not a dependency of this repository);
 *                    without it the script prints the authorization URL and waits for you to
 *                    open it in a browser yourself
 *   CHROME_PATH      default /usr/bin/google-chrome
 *   SHOTS_DIR        where to write screenshots of the consent page (light, dark, 390px wide)
 *
 * Exit status 0 when the token verifies: signed by the server's JWKS, issuer, audience (the
 * resource), expiry and client all as they must be.
 */
import { createPublicKey, verify } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { auth } from '@modelcontextprotocol/client';

const MCP_URL = process.env.MCP_URL ?? 'http://w1246.localhost:5246/mcp';
const HOST_MAP = new Map(
	(process.env.RESOLVE ?? 'w1246.localhost=127.0.0.46')
		.split(',')
		.map((pair) => pair.split('=').map((part) => part.trim()))
		.filter(([host, address]) => host && address)
);
const ORIGIN = new URL(MCP_URL).origin;
const CLIENT_PORT = 5346;
const CLIENT_ID = 'https://mcp-client.test/client.json';
const REDIRECT_URI = `http://127.0.0.1:${CLIENT_PORT}/callback`;
const GM_EMAIL = process.env.GM_EMAIL;
const GM_PASSWORD = process.env.GM_PASSWORD;
const WANTED_UNIVERSES = (process.env.UNIVERSES ?? '')
	.split(',')
	.map((name) => name.trim())
	.filter(Boolean);
const WANTED_SCOPES = (process.env.SCOPES ?? '')
	.split(',')
	.map((name) => name.trim())
	.filter(Boolean);

const log = (message) => console.log(`[flow] ${message}`);
const fail = (message) => {
	console.error(`[flow] FAILED: ${message}`);
	process.exitCode = 1;
};

/**
 * `fetch`, reaching a host in `HOST_MAP` at its mapped address while keeping the name as the
 * Host header (Better Auth matches `/api/auth` against its base URL's origin, so the name has
 * to arrive intact; `fetch` will not let a script set Host, `node:http` will).
 */
function mappedFetch(input, init = {}) {
	const request = input instanceof Request ? input : undefined;
	const url = new URL(request ? request.url : String(input));
	if (!HOST_MAP.has(url.hostname)) return fetch(input, init);
	const method = init.method ?? request?.method ?? 'GET';
	const headers = Object.fromEntries(new Headers(init.headers ?? request?.headers));
	const body = init.body === undefined ? undefined : String(init.body);
	if (body !== undefined && init.body instanceof URLSearchParams) {
		headers['content-type'] ??= 'application/x-www-form-urlencoded';
	}
	return new Promise((resolve, reject) => {
		const outgoing = httpRequest(
			{
				host: HOST_MAP.get(url.hostname),
				port: url.port,
				path: `${url.pathname}${url.search}`,
				method,
				headers: { ...headers, host: url.host }
			},
			(incoming) => {
				const chunks = [];
				incoming.on('data', (chunk) => chunks.push(chunk));
				incoming.on('end', () =>
					resolve(
						new Response([204, 304].includes(incoming.statusCode) ? null : Buffer.concat(chunks), {
							status: incoming.statusCode,
							headers: Object.entries(incoming.headers).flatMap(([name, value]) =>
								(Array.isArray(value) ? value : [value]).map((one) => [name, one])
							)
						})
					)
				);
			}
		);
		outgoing.on('error', reject);
		outgoing.end(body);
	});
}

/** The client's own server: its Client ID Metadata Document, and the redirect target. */
function startClientServer() {
	let resolveCallback;
	const callback = new Promise((resolve) => (resolveCallback = resolve));
	const server = createServer((request, response) => {
		const url = new URL(request.url ?? '/', `http://127.0.0.1:${CLIENT_PORT}`);
		if (url.pathname === '/client.json') {
			log(`served the client metadata document (Host: ${request.headers.host})`);
			response.writeHead(200, {
				'content-type': 'application/json',
				'cache-control': 'max-age=60'
			});
			response.end(
				JSON.stringify({
					client_id: CLIENT_ID,
					client_name: 'MCP SDK flow script',
					client_uri: 'https://mcp-client.test',
					redirect_uris: [REDIRECT_URI],
					grant_types: ['authorization_code', 'refresh_token'],
					response_types: ['code'],
					token_endpoint_auth_method: 'none'
				})
			);
			return;
		}
		if (url.pathname === '/callback') {
			response.writeHead(200, { 'content-type': 'text/plain' });
			response.end('Connected. You can close this window.');
			resolveCallback(url.searchParams);
			return;
		}
		response.writeHead(404).end();
	});
	return new Promise((resolve) =>
		server.listen(CLIENT_PORT, '127.0.0.1', () => resolve({ server, callback }))
	);
}

/** An in-memory `OAuthClientProvider`: what a real MCP client persists between steps. */
function createProvider() {
	const store = {
		tokens: undefined,
		verifier: undefined,
		clientInformation: undefined,
		discovery: undefined
	};
	return {
		store,
		authorizationUrl: undefined,
		get redirectUrl() {
			return REDIRECT_URI;
		},
		clientMetadataUrl: CLIENT_ID,
		get clientMetadata() {
			return {
				client_name: 'MCP SDK flow script',
				redirect_uris: [REDIRECT_URI],
				grant_types: ['authorization_code', 'refresh_token'],
				response_types: ['code'],
				token_endpoint_auth_method: 'none'
			};
		},
		state: () => 'state-from-the-flow-script',
		// The SDK binds the callback to the authorization server it discovered (SEP-2352).
		saveDiscoveryState: (state) => void (store.discovery = state),
		discoveryState: () => store.discovery,
		clientInformation: () => store.clientInformation,
		saveClientInformation: (information) => void (store.clientInformation = information),
		tokens: () => store.tokens,
		saveTokens: (tokens) => void (store.tokens = tokens),
		saveCodeVerifier: (verifier) => void (store.verifier = verifier),
		codeVerifier: () => store.verifier,
		redirectToAuthorization(url) {
			this.authorizationUrl = url;
		}
	};
}

/** Signs in on the page the authorization request lands on, then ticks and allows. */
async function driveBrowser(authorizationUrl) {
	if (!process.env.PUPPETEER_CORE) {
		log('PUPPETEER_CORE is not set. Open this URL in a browser, sign in, and press Allow:');
		console.log(String(authorizationUrl));
		return;
	}
	if (!GM_EMAIL || !GM_PASSWORD) throw new Error('GM_EMAIL and GM_PASSWORD are required');
	const puppeteer = createRequire(`${process.env.PUPPETEER_CORE}/package.json`)(
		process.env.PUPPETEER_CORE
	);
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
		headless: true,
		args: [
			'--no-sandbox',
			'--headless=new',
			`--host-resolver-rules=${[...HOST_MAP].map(([host, address]) => `MAP ${host} ${address}`).join(', ')}`
		]
	});
	try {
		const page = await browser.newPage();
		await page.setViewport({ width: 1280, height: 900 });
		// The client's redirect is plain http on a loopback address; nothing else is intercepted.
		await page.goto(String(authorizationUrl), { waitUntil: 'networkidle0' });

		if (page.url().includes('/auth/sign-in')) {
			log(
				'signed out: the authorization request landed on the sign-in page with its request attached'
			);
			await page.type('#email', GM_EMAIL);
			await page.type('#password', GM_PASSWORD);
			await Promise.all([
				page.waitForFunction(() => location.pathname === '/auth/consent', { timeout: 30000 }),
				page.click('button[type=submit]')
			]);
		}
		if (!page.url().includes('/auth/consent')) {
			throw new Error(`expected the consent page, got ${page.url()}`);
		}
		log('on the consent page');
		await page.waitForSelector('input[name=universe], form');

		if (process.env.SHOTS_DIR) {
			mkdirSync(process.env.SHOTS_DIR, { recursive: true });
			for (const [name, viewport, scheme] of [
				['consent-light-desktop', { width: 1280, height: 900 }, 'light'],
				['consent-dark-desktop', { width: 1280, height: 900 }, 'dark'],
				['consent-light-mobile', { width: 390, height: 844 }, 'light']
			]) {
				await page.setViewport(viewport);
				await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
				await page.evaluate(() => document.fonts.ready);
				// Buttons transition their colours; a shot taken in the same tick shows the old scheme.
				await new Promise((resolve) => setTimeout(resolve, 400));
				await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
				log(`wrote ${process.env.SHOTS_DIR}/${name}.png`);
			}
			await page.setViewport({ width: 1280, height: 900 });
			await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
		}

		// Tick the universes asked for (the first one by default), and the scopes.
		const universes = await page.$$eval('input[name=universe]', (boxes) =>
			boxes.map((box) => ({
				value: box.value,
				name: box.closest('label')?.textContent?.trim() ?? ''
			}))
		);
		log(`universes offered: ${universes.map((u) => u.name).join(', ') || '(none)'}`);
		const chosen = WANTED_UNIVERSES.length
			? universes.filter((u) => WANTED_UNIVERSES.includes(u.name))
			: universes.slice(0, 1);
		if (chosen.length === 0) throw new Error('no universe to tick');
		for (const universe of chosen)
			await page.click(`input[name=universe][value="${universe.value}"]`);
		if (WANTED_SCOPES.length) {
			for (const box of await page.$$('input[name=scope]')) {
				const value = await box.evaluate((el) => el.value);
				const checked = await box.evaluate((el) => el.checked);
				if (checked !== WANTED_SCOPES.includes(value)) await box.click();
			}
		}
		log(`ticking ${chosen.map((u) => u.name).join(', ')}, then Allow`);
		await Promise.all([
			page.waitForResponse((response) => response.url().startsWith(REDIRECT_URI), {
				timeout: 30000
			}),
			page.click('button[name=decision][value=allow]')
		]);
	} finally {
		await browser.close();
	}
}

/** Checks the access token the way a resource server will: signature against the server's
 * own JWKS, then issuer, audience, expiry and the client. */
async function verifyAccessToken(accessToken) {
	const [encodedHeader, encodedPayload, encodedSignature] = accessToken.split('.');
	const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString());
	const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString());
	const jwks = await (await mappedFetch(`${ORIGIN}/api/auth/jwks`)).json();
	const jwk = jwks.keys.find((key) => key.kid === header.kid);
	if (!jwk) throw new Error(`no key ${header.kid} in the JWKS`);
	const signatureOk = verify(
		null,
		Buffer.from(`${encodedHeader}.${encodedPayload}`),
		createPublicKey({ key: jwk, format: 'jwk' }),
		Buffer.from(encodedSignature, 'base64url')
	);
	const audience = [payload.aud].flat();
	const checks = {
		signature: signatureOk,
		issuer: payload.iss === `${ORIGIN}/api/auth`,
		audience: audience.length === 1 && audience[0] === MCP_URL,
		notExpired: payload.exp * 1000 > Date.now(),
		client: payload.azp === CLIENT_ID
	};
	return { header, payload, checks };
}

const { server, callback } = await startClientServer();
try {
	const provider = createProvider();

	log(`discovering ${MCP_URL}`);
	const first = await auth(provider, { serverUrl: MCP_URL, fetchFn: mappedFetch });
	if (first !== 'REDIRECT' || !provider.authorizationUrl) {
		throw new Error(`expected the SDK to ask for a redirect, got ${first}`);
	}
	const url = provider.authorizationUrl;
	log(`authorization request: client_id=${url.searchParams.get('client_id')}`);
	log(`  scope=${url.searchParams.get('scope')}`);
	log(`  resource=${url.searchParams.get('resource')}`);
	log(`  code_challenge_method=${url.searchParams.get('code_challenge_method')}`);
	if (url.searchParams.get('client_id') !== CLIENT_ID) throw new Error('the SDK did not use CIMD');

	const browserRun = driveBrowser(url);
	const params = await Promise.race([callback, browserRun.then(() => callback)]);
	await browserRun;
	if (params.get('error'))
		throw new Error(
			`the server answered ${params.get('error')}: ${params.get('error_description')}`
		);
	log(
		`redirect received: code=${params.get('code') ? '<present>' : '<missing>'} iss=${params.get('iss')}`
	);

	const second = await auth(provider, {
		serverUrl: MCP_URL,
		fetchFn: mappedFetch,
		authorizationCode: params.get('code') ?? undefined,
		iss: params.get('iss') ?? undefined
	});
	if (second !== 'AUTHORIZED') throw new Error(`expected AUTHORIZED, got ${second}`);

	const tokens = provider.store.tokens;
	log(`token_type=${tokens.token_type} expires_in=${tokens.expires_in} scope="${tokens.scope}"`);
	log(`refresh token: ${tokens.refresh_token ? 'issued' : 'not issued'}`);
	const { header, payload, checks } = await verifyAccessToken(tokens.access_token);
	log(`JWT header: ${JSON.stringify(header)}`);
	log(
		`JWT claims: ${JSON.stringify({ iss: payload.iss, aud: payload.aud, sub: payload.sub, azp: payload.azp, scope: payload.scope, exp: payload.exp, jti: payload.jti })}`
	);
	log(`checks: ${JSON.stringify(checks)}`);
	if (!Object.values(checks).every(Boolean)) throw new Error('the access token did not verify');
	log('OK: authorization code flow with PKCE and CIMD completed, token bound to the /mcp resource');
} catch (error) {
	fail(error instanceof Error ? (error.stack ?? error.message) : String(error));
} finally {
	server.close();
	server.closeAllConnections?.();
}
