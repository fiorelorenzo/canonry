/**
 * LOR-2282: what a page makes the browser fetch. No server library reaches it, and what every
 * page loads stays what every page needs; the rest comes with the page that uses it.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { reach, routeFiles, SRC } from './client-graph.ts';

const at = (file: string) => path.join(SRC, file);
const short = (chain: string[]) =>
	chain.map((step) => step.replace(`${SRC}/`, '').replace(/.*\/packages\//, 'packages/'));

/** The chains that reach any of `forbidden`, so a failure says which import to cut. */
const found = (reached: Map<string, string[]>, forbidden: RegExp) =>
	[...reached].filter(([key]) => forbidden.test(key)).map(([, chain]) => short(chain).join(' > '));

const everyLayoutImports = [
	at('routes/+layout.svelte'),
	at('routes/+layout.ts'),
	at('routes/+error.svelte'),
	at('hooks.client.ts')
];

describe('what the browser is sent', () => {
	it('holds no server library, whenever it is loaded', () => {
		const reached = reach([...routeFiles(), at('hooks.client.ts')], { lazy: true });
		expect(
			found(
				reached,
				// `@canonry/db/rules` with what it re-exports, and the import's outcome note, are leaves
				// written for a browser.
				/^(drizzle-orm|postgres|sharp|ai|@ai-sdk\/.*|@qdrant\/.*)$|\/packages\/(ai|copilot|import(?!\/src\/outcome-note\.ts$)|indexing|media|tools|vector|warm)\/|\/packages\/db\/src\/(?!rules\.ts$|schema\/(shipped-kinds|claim-interval|predicate)\.ts$)/
			)
		).toEqual([]);
	}, 120_000);

	it('asks every page for no shell, dialog, map, editor, parser or second language', () => {
		const reached = reach(everyLayoutImports, { lazy: false });
		expect(
			found(
				reached,
				/^(bits-ui|zod|better-auth|@better-auth\/.*|markdown-it|@codemirror\/.*)$|components\/(shell\/(AppShell|Sidebar|PhoneNav)|command\/OneField|proposals\/|map\/|entry\/[A-Z])|\/i18n\/(en|it)\.ts$|packages\/map\//
			)
		).toEqual([]);
	}, 120_000);

	it('gives a visitor, a player and the account doors nothing of the app shell', () => {
		const outside = routeFiles().filter((file) =>
			/routes\/(\+page|p\/|u\/|auth\/|docs\/|privacy\/)/.test(file)
		);
		expect(outside.length).toBeGreaterThan(10);
		const reached = reach([...everyLayoutImports, ...outside], { lazy: false });
		expect(
			found(reached, /components\/(shell\/(AppShell|Sidebar|PhoneNav)|command\/OneField)/)
		).toEqual([]);
	}, 120_000);
});
