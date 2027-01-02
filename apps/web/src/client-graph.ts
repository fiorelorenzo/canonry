/**
 * The import graph of what the browser is sent, read from the sources, for `client-weight.test.ts`
 * (LOR-2282). Imports that only carry types are dropped by compiling each file first, so what is
 * left is what the bundler follows.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { compile, compileModule } from 'svelte/compiler';
import ts from 'typescript';

export const SRC = path.resolve(import.meta.dirname);
const PACKAGES = path.resolve(SRC, '../../../packages');

export interface Imported {
	specifier: string;
	/** Reached only by `import()`, so loaded when it runs and not with its importer. */
	lazy: boolean;
}

const cache = new Map<string, Imported[]>();

function javascriptOf(file: string): string {
	let source = readFileSync(file, 'utf-8');
	if (file.endsWith('.svelte')) {
		source = compile(source, { filename: file, generate: 'client', runes: true }).js.code;
	}
	const { outputText } = ts.transpileModule(source, {
		fileName: file.replace(/\.svelte$/, '.ts'),
		compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext }
	});
	return file.endsWith('.svelte.ts')
		? compileModule(outputText, { filename: file, generate: 'client' }).js.code
		: outputText;
}

export function importsOf(file: string): Imported[] {
	let found = cache.get(file);
	if (found) return found;
	found = [];
	if (/\.(ts|js|svelte)$/.test(file)) {
		const tree = ts.createSourceFile('m.js', javascriptOf(file), ts.ScriptTarget.ESNext);
		const add = (node: ts.Node | undefined, lazy: boolean) => {
			if (node && ts.isStringLiteral(node)) found!.push({ specifier: node.text, lazy });
		};
		const visit = (node: ts.Node) => {
			if (ts.isImportDeclaration(node)) add(node.moduleSpecifier, false);
			else if (ts.isExportDeclaration(node)) add(node.moduleSpecifier, false);
			else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
				add(node.arguments[0], true);
			}
			ts.forEachChild(node, visit);
		};
		visit(tree);
	}
	cache.set(file, found);
	return found;
}

const asFile = (base: string): string | undefined =>
	[
		base,
		base.replace(/\.js$/, '.ts'),
		`${base}.ts`,
		`${base}.js`,
		path.join(base, 'index.ts')
	].find((file) => existsSync(file) && statSync(file).isFile());

/** The file a specifier names in this repo, or the package it names outside it. */
export function resolveImport(
	from: string,
	specifier: string
): { file: string } | { name: string } {
	const own = specifier.startsWith('#lib/')
		? path.join(SRC, 'lib', specifier.slice(5))
		: specifier.startsWith('.')
			? path.resolve(path.dirname(from), specifier.split('?')[0]!)
			: undefined;
	if (own) {
		const file = asFile(own);
		return file ? { file } : { name: specifier };
	}
	const workspace = /^@canonry\/([^/]+)(\/.+)?$/.exec(specifier);
	if (workspace) {
		const root = path.join(PACKAGES, workspace[1]!);
		const { exports } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf-8')) as {
			exports: Record<string, string>;
		};
		const target = exports[workspace[2] ? `.${workspace[2]}` : '.'];
		if (target) return { file: path.join(root, target) };
	}
	const parts = specifier.split('/');
	return { name: specifier.startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]! };
}

/** Every module reachable from `roots`, each with the chain that first reached it. Packages
 * outside the repo are named and not followed. `lazy` follows `import()` too. */
export function reach(
	roots: readonly string[],
	{ lazy }: { lazy: boolean }
): Map<string, string[]> {
	const seen = new Map<string, string[]>(roots.map((root) => [root, [root]]));
	const queue = [...roots];
	for (let i = 0; i < queue.length; i++) {
		const file = queue[i]!;
		const chain = seen.get(file)!;
		for (const imported of importsOf(file)) {
			if (imported.lazy && !lazy) continue;
			const found = resolveImport(file, imported.specifier);
			const key = 'file' in found ? found.file : found.name;
			if (seen.has(key)) continue;
			seen.set(key, [...chain, key]);
			if ('file' in found) queue.push(found.file);
		}
	}
	return seen;
}

/** The files SvelteKit sends to the browser by themselves: every component of a route and the
 * universal loads. */
export function routeFiles(dir = path.join(SRC, 'routes')): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) return routeFiles(full);
		return /^\+(page|layout|error)\.svelte$|^\+(page|layout)\.ts$/.test(entry.name) ? [full] : [];
	});
}
